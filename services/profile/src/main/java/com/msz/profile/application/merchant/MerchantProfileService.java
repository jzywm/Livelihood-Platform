package com.msz.profile.application.merchant;

import com.msz.common.api.ErrorCode;
import com.msz.profile.application.port.CredCaller;
import com.msz.profile.application.port.CredMerchantSnapshot;
import com.msz.profile.application.port.CredProfilePort;
import com.msz.profile.application.port.CredUnavailableException;
import com.msz.profile.domain.support.ProfileBusinessException;
import com.msz.profile.pojo.vo.MerchantProfileView;
import java.util.regex.Pattern;
import org.springframework.stereotype.Service;

/**
 * 商铺画像用例（任务 7.2；契约 {@code GET /profile/merchants/{merchantId}}，M2 简化版 design D7）。
 *
 * <p><b>只读 CRED、不落库</b>：本类只有 {@link CredProfilePort} 一个依赖——不注入任何
 * {@code repository/} / {@code pojo/entity} / 事务，因此信用分没有写入本服务的路径
 * （{@code er.md} 三表也没有信用分列；C8「不另立第二套评分」）。</p>
 *
 * <p><b>错误码取平台既有码</b>：</p>
 * <ul>
 *   <li>商户号为空 / 格式非法 → {@code 1001} / {@code 1002}（与 CRED 的商户号解析口径一致：
 *       {@code m_} 前缀或裸十进制）；</li>
 *   <li>CRED 明确回 404（商户不存在）→ {@code 3006}（HTTP 404，spec「未知商户返回 404」）；</li>
 *   <li>CRED 调不通 / 超时 / 5xx / 响应不合法 → {@code 5002}（{@code DEPENDENCY_TIMEOUT}，
 *       HTTP 500）——<b>不</b>把依赖故障伪装成 404，也<b>不</b>静默伪造分数（design D7 / C-10）。</li>
 * </ul>
 *
 * <p><b>信用分缺失不是错误</b>：CRED 无该主体信用分记录时端口返回 {@code creditScore=null}，
 * 本用例照常 200，由 {@link MerchantProfileAssembler} 派生 {@code riskLevel=UNKNOWN}。</p>
 */
@Service
public class MerchantProfileService {

    /** 商户号格式：{@code m_} 前缀或裸十进制（与 CRED {@code BusinessNo} 的入参口径一致）。 */
    private static final Pattern MERCHANT_ID_PATTERN = Pattern.compile("^(?:m_)?[0-9]{1,19}$");

    private final CredProfilePort credProfilePort;

    public MerchantProfileService(CredProfilePort credProfilePort) {
        this.credProfilePort = credProfilePort;
    }

    /**
     * 查询商铺画像：读 CRED 档案 + 信用分，聚合特征并按阈值派生 {@code riskLevel}。
     *
     * @param merchantId 契约路径参数（{@code m_} 前缀或裸十进制，可带首尾空白）
     * @param accountId  调用方账户号（网关注入的 {@code X-User-Id}，转发给 CRED 做身份校验）
     * @param role       调用方角色（网关注入的 {@code X-User-Role}，可空，原样转发）
     * @return 契约视图 {@link MerchantProfileView}
     * @throws ProfileBusinessException 商户号非法（1001 / 1002）、未知商户（3006）、CRED 不可用（5002）
     */
    public MerchantProfileView view(String merchantId, String accountId, String role) {
        String id = requireMerchantId(merchantId);
        CredMerchantSnapshot snapshot;
        try {
            snapshot = credProfilePort
                    .fetch(id, new CredCaller(accountId, role))
                    .orElseThrow(() -> new ProfileBusinessException(
                            ErrorCode.OBJECT_NOT_FOUND, "商户不存在（3006）"));
        } catch (CredUnavailableException e) {
            // 依赖段错误码：5002 依赖超时 / 熔断（HTTP 500）；原始异常只进日志
            throw new ProfileBusinessException(ErrorCode.DEPENDENCY_TIMEOUT,
                    "CRED 不可用：无法读取商户档案或信用分");
        }
        if (snapshot == null || snapshot.archive() == null) {
            throw new ProfileBusinessException(ErrorCode.DEPENDENCY_TIMEOUT,
                    "CRED 返回的商户档案为空");
        }
        return MerchantProfileAssembler.assemble(snapshot);
    }

    /**
     * 商户号校验：非空 → 1001；不符合 {@code m_} 前缀或裸十进制 → 1002。
     *
     * <p>先本地判格式，避免把明显非法的路径参数打到 CRED 再换回一个依赖错误；格式口径与 CRED
     * {@code BusinessNo.parseAs(MERCHANT, raw)} 一致。</p>
     */
    static String requireMerchantId(String raw) {
        if (raw == null || raw.isBlank()) {
            throw new ProfileBusinessException(ErrorCode.PARAM_MISSING, "商户号不能为空");
        }
        String id = raw.trim();
        if (!MERCHANT_ID_PATTERN.matcher(id).matches()) {
            throw new ProfileBusinessException(ErrorCode.PARAM_FORMAT,
                    "商户号格式非法：只接受 m_ 前缀或十进制数字");
        }
        return id;
    }
}