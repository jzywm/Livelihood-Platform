package com.msz.cred.application.score;

import com.msz.common.api.ErrorCode;
import com.msz.cred.application.port.AuthContext;
import com.msz.cred.domain.model.Role;
import com.msz.cred.domain.model.SubjectType;
import com.msz.cred.domain.support.CredBusinessException;
import com.msz.cred.pojo.bo.CreditScoreSummary;
import com.msz.cred.pojo.entity.CreditScore;
import com.msz.cred.pojo.entity.Merchant;
import com.msz.cred.pojo.entity.Person;
import com.msz.cred.repository.CreditScoreDao;
import com.msz.cred.repository.MerchantDao;
import com.msz.cred.repository.PersonDao;
import java.util.Objects;

/**
 * 我的信用分用例（CRED-13：{@code GET /cred/score/mine}）。
 *
 * <p><b>按登录主体自动定位、无需入参</b>（openapi：「按登录主体自动定位，无需传参」）：</p>
 * <ul>
 *   <li>{@code MERCHANT} 角色 → {@code merchant.account_id} 对应商户主体（{@code subject_type=MERCHANT}）；</li>
 *   <li>{@code WORKER} / {@code CONSUMER} 角色 → {@code person.account_id} 对应人员主体
 *       （{@code subject_type=PERSON}）；</li>
 *   <li>其余角色（{@code SUPPLIER} / {@code REGULATOR} / {@code OPERATOR}）在本域没有账号档案，
 *       一律 3006。</li>
 * </ul>
 *
 * <p><b>不接受任何身份入参</b>：本方法唯一的身份来源是 {@link AuthContext}（由接入层从可信身份头
 * 解析并写入请求属性，design D6）；调用方即便传入 {@code accountId} / {@code subjectId} 查询参数也不参与
 * 定位（Controller 也不声明这两个参数），因此服务 MUST NOT 允许指定他人身份。</p>
 *
 * <p><b>3006 的两种情形</b>（spec「无对应档案 → 3006」）：账户无商户/人员档案；或档案存在但
 * {@code credit_score} 尚无该主体行。</p>
 */
public class ScoreMineService {

    private final CreditScoreDao creditScoreDao;
    private final MerchantDao merchantDao;
    private final PersonDao personDao;

    public ScoreMineService(CreditScoreDao creditScoreDao, MerchantDao merchantDao, PersonDao personDao) {
        this.creditScoreDao = Objects.requireNonNull(creditScoreDao, "creditScoreDao");
        this.merchantDao = Objects.requireNonNull(merchantDao, "merchantDao");
        this.personDao = Objects.requireNonNull(personDao, "personDao");
    }

    /**
     * 查询当前登录主体的信用分与可申诉扣分明细。
     *
     * @param authContext 登录主体（接入层已校验，不得为 null）
     * @return 信用分结果（含 {@code deductions}）
     * @throws CredBusinessException 无对应档案或主体无信用分行（3006）
     */
    public CreditScoreSummary mine(AuthContext authContext) {
        Objects.requireNonNull(authContext, "authContext");
        Long accountId = numericAccountId(authContext.accountId());
        if (accountId == null) {
            throw notFound(authContext.accountId());
        }
        Role role = authContext.role();
        if (role == Role.MERCHANT) {
            Merchant merchant = merchantDao.selectByAccountId(accountId);
            if (merchant == null) {
                throw notFound(authContext.accountId());
            }
            return scoreOf(SubjectType.MERCHANT, merchant.getMerchantId(), authContext.accountId());
        }
        if (role == Role.WORKER || role == Role.CONSUMER) {
            Person person = personDao.selectByAccountId(accountId);
            if (person == null) {
                throw notFound(authContext.accountId());
            }
            return scoreOf(SubjectType.PERSON, person.getPersonId(), authContext.accountId());
        }
        throw notFound(authContext.accountId());
    }

    private CreditScoreSummary scoreOf(SubjectType type, long subjectId, String accountId) {
        CreditScore row = creditScoreDao.select(type.code(), subjectId);
        if (row == null) {
            throw notFound(accountId);
        }
        return CreditScoreSummaryFactory.of(row);
    }

    /**
     * ACC 账户号 → 库内 {@code account_id}（bigint）。
     *
     * <p>账户号是字符串（design D6：{@code X-User-Id} 是 ACC 账户号，不是商户号/人员号），而库里
     * {@code account_id} 是 bigint；非十进制账户号不可能有档案，返回 {@code null} 由调用方翻译成 3006
     * （而不是把身份头当成用户参数报 1002）。</p>
     */
    private static Long numericAccountId(String raw) {
        if (raw == null || raw.isBlank()) {
            return null;
        }
        try {
            return Long.parseLong(raw.trim());
        } catch (NumberFormatException e) {
            return null;
        }
    }

    private static CredBusinessException notFound(String accountId) {
        return new CredBusinessException(ErrorCode.OBJECT_NOT_FOUND,
                "登录账户无对应商户/人员档案或信用分（3006）：" + accountId);
    }
}
