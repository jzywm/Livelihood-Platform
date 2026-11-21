package com.msz.cred.application.merchant;

import com.msz.common.api.ErrorCode;
import com.msz.common.idgen.IdGenerator;
import com.msz.cred.application.port.AuthContext;
import com.msz.cred.domain.model.PriceStatus;
import com.msz.cred.domain.support.CredBusinessException;
import com.msz.cred.pojo.bo.PriceHistoryItemResult;
import com.msz.cred.pojo.bo.PriceListQueryResult;
import com.msz.cred.pojo.bo.PriceListResult;
import com.msz.cred.pojo.dto.PriceItemRequest;
import com.msz.cred.pojo.dto.PriceListUpdateRequest;
import com.msz.cred.pojo.entity.Merchant;
import com.msz.cred.pojo.entity.MerchantArchive;
import com.msz.cred.pojo.entity.PriceList;
import com.msz.cred.repository.MerchantArchiveDao;
import com.msz.cred.repository.MerchantDao;
import com.msz.cred.repository.PriceListDao;
import java.math.BigDecimal;
import java.time.LocalDateTime;
import java.util.List;
import org.springframework.stereotype.Service;

/**
 * CRED-06 / CRED-07 价格公示与版本留痕（{@code GET|PUT /cred/merchants/{merchantId}/price}）。
 *
 * <p><b>只增不改</b>：每次 {@code PUT} 插入一个新版本行，旧版本行保持原值可查；当前公示版本 =
 * {@code max(version)}（`er.md` §6.3「版本留痕」）。</p>
 *
 * <p><b>版本乐观锁</b>：{@code version} 与当前最大版本不等 → 3007 且不新增行。应用层先比
 * {@code price_list} 的 {@code max(version)}（任务口径），仓库层再把 {@code merchant_archive.price_version}
 * 写进 {@code WHERE} 做第二道锁（{@code PriceListDao.publishVersion}）——两处不一致时以仓库层锁失败
 * 兜底，同样 3007、同样不插行。</p>
 *
 * <p><b>design D15</b>：写入即 {@code PUBLISHED}，<b>不提供</b> {@code DRAFT}/{@code DISPUTED} 的置位路径；
 * {@code er.md} §5.7「价格公示状态机是否入 openapi」评审项仍开放，定档后以 {@code V2__} 迁移 +
 * 新 operation 承接。</p>
 *
 * <p><b>价格精度</b>：{@code price} 输入 {@link BigDecimal}，落 JSON 列与 API 输出一律
 * {@code toPlainString()} 字符串小数（如 {@code "12.50"}），不让浮点数进入任何一环（`er.md` §6）。</p>
 *
 * <p><b>无版本行的返回口径（已固定，TODO(P-xx) 待裁决）</b>：商户存在但从未维护价目表时，
 * 回<b>空 {@code items} + {@code version=archive.price_version}（默认 0）+ 快照 {@code updatedAt}</b>，
 * {@code history} 为空。理由：契约把 {@code version}/{@code updatedAt} 列为 required，而 3005 表示
 * 「商户未入驻」——已入驻商户不应被报成未入驻；此口径也可能被改为 3005，两处（本类与
 * {@code MerchantArchiveQueryService}）必须同步改。商户不存在 → 3006（查询）/ 3005（更新）。</p>
 */
@Service
public class MerchantPriceService {

    private final MerchantDao merchantDao;
    private final MerchantArchiveDao merchantArchiveDao;
    private final PriceListDao priceListDao;
    private final IdGenerator idGenerator;

    public MerchantPriceService(MerchantDao merchantDao,
                               MerchantArchiveDao merchantArchiveDao,
                               PriceListDao priceListDao,
                               IdGenerator idGenerator) {
        this.merchantDao = merchantDao;
        this.merchantArchiveDao = merchantArchiveDao;
        this.priceListDao = priceListDao;
        this.idGenerator = idGenerator;
    }

    /**
     * 价目表查询（当前公示版本 + 版本历史）。
     *
     * @param merchantId 库内商户号
     * @throws CredBusinessException 商户不存在（3006）
     */
    public PriceListQueryResult query(long merchantId) {
        Merchant merchant = merchantDao.selectById(merchantId);
        if (merchant == null) {
            throw new CredBusinessException(ErrorCode.OBJECT_NOT_FOUND, "商户不存在（3006）");
        }
        List<PriceList> versions = priceListDao.selectHistory(merchantId);
        List<PriceHistoryItemResult> history = versions.stream()
                .map(row -> new PriceHistoryItemResult(
                        row.getVersion() == null ? 0 : row.getVersion(), row.getUpdatedAt()))
                .toList();
        PriceList latest = priceListDao.selectLatest(merchantId);
        if (latest == null) {
            MerchantArchive archive = merchantArchiveDao.selectById(merchantId);
            int version = archive == null || archive.getPriceVersion() == null
                    ? 0 : archive.getPriceVersion();
            LocalDateTime updatedAt = archive == null ? merchant.getUpdatedAt() : archive.getUpdatedAt();
            return new PriceListQueryResult(List.of(), version, updatedAt, List.of());
        }
        return new PriceListQueryResult(
                MerchantJson.parseItems(latest.getItems()),
                latest.getVersion(),
                latest.getUpdatedAt(),
                history);
    }

    /**
     * 价目表维护（写入新版本，只增不改）。
     *
     * @param auth    鉴权上下文（账户号用于本人判定与 {@code updated_by}）
     * @param request 价目条目 + 乐观锁版本号
     * @param now     业务时间（版本生效/留痕时间）
     * @throws CredBusinessException 1001 / 1003 / 2002 / 3005 / 3007
     */
    public PriceListResult publish(AuthContext auth, long merchantId,
                                   PriceListUpdateRequest request, LocalDateTime now) {
        long accountId = MerchantSupport.parseAccountId(auth.accountId());
        Merchant merchant = merchantDao.selectById(merchantId);
        if (merchant == null) {
            throw new CredBusinessException(ErrorCode.MERCHANT_NOT_ONBOARDED, "商户未入驻（3005）");
        }
        if (merchant.getAccountId() != accountId) {
            throw new CredBusinessException(ErrorCode.FORBIDDEN, "仅商户本人可维护价目表（2002）");
        }
        List<PriceItemRequest> items = validateItems(request.items());
        if (request.version() == null) {
            throw new CredBusinessException(ErrorCode.PARAM_MISSING, "缺少必填字段：version");
        }

        PriceList latest = priceListDao.selectLatest(merchantId);
        int currentVersion = latest == null || latest.getVersion() == null ? 0 : latest.getVersion();
        if (request.version() != currentVersion) {
            throw new CredBusinessException(ErrorCode.STATUS_NOT_ALLOWED,
                    "价目表已被他人更新，version 与当前最大版本不一致（3007）");
        }

        PriceList newVersion = new PriceList();
        newVersion.setPriceListId(idGenerator.nextId());
        newVersion.setMerchantId(merchantId);
        newVersion.setVersion(currentVersion + 1);
        newVersion.setItems(MerchantJson.itemsJson(items));
        // design D15：写入即公示；DRAFT/DISPUTED 无置位路径（er.md §5.7 评审项仍开放）。
        newVersion.setStatus(PriceStatus.PUBLISHED.code());
        newVersion.setUpdatedBy(accountId);
        newVersion.setCreatedAt(now);
        newVersion.setUpdatedAt(now);

        priceListDao.publishVersion(newVersion, currentVersion);
        return new PriceListResult(
                MerchantJson.parseItems(newVersion.getItems()),
                newVersion.getVersion(),
                now);
    }

    private static List<PriceItemRequest> validateItems(List<PriceItemRequest> items) {
        if (items == null) {
            throw new CredBusinessException(ErrorCode.PARAM_MISSING, "缺少必填字段：items");
        }
        for (PriceItemRequest item : items) {
            if (item == null) {
                throw new CredBusinessException(ErrorCode.PARAM_MISSING, "价目条目不得为空");
            }
            MerchantSupport.requireText(item.name(), "items[].name");
            if (item.price() == null) {
                throw new CredBusinessException(ErrorCode.PARAM_MISSING, "缺少必填字段：items[].price");
            }
            if (item.price().compareTo(BigDecimal.ZERO) < 0) {
                throw new CredBusinessException(ErrorCode.PARAM_RANGE, "价格不得为负数");
            }
        }
        return items;
    }
}