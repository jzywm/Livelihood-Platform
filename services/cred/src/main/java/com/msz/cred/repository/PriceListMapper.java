package com.msz.cred.repository;

import com.msz.cred.pojo.entity.PriceList;
import java.util.List;
import org.apache.ibatis.annotations.Insert;
import org.apache.ibatis.annotations.Param;
import org.apache.ibatis.annotations.Select;

/**
 * {@code price_list} 表注解式 Mapper（`er.md` §6.3 / §7.3，版本留痕、只增不改）。
 *
 * <p><b>版本留痕</b>：每次维护插入新版本行，旧版本行保持原值；{@code uk_merchant_version}
 * 既定位当前/历史版本，也是「同商户版本唯一」的幂等键。查询用 {@code ORDER BY version DESC}
 * 取当前公示版本，历史行按同一索引倒序直查。</p>
 *
 * <p><b>乐观锁位置</b>：版本锁不在本表 UPDATE（本表只增），而在同一事务内对
 * {@code merchant_archive.price_version} 的条件更新（见
 * {@link MerchantArchiveMapper#advancePriceVersion}）。</p>
 *
 * <p><b>JSON 列</b>：{@code items} 以 {@link String} 承载 JSON 文本（design
 * 「JSON 列按字符串往返」）。</p>
 */
public interface PriceListMapper {

    /** 插入一个新版本行（8 列逐列对齐 `er.md` §6.3）。 */
    @Insert("INSERT INTO price_list (price_list_id, merchant_id, version, items, status, updated_by, "
            + "created_at, updated_at) VALUES (#{priceListId}, #{merchantId}, #{version}, #{items}, "
            + "#{status}, #{updatedBy}, #{createdAt}, #{updatedAt})")
    int insert(PriceList priceList);

    /** 当前公示版本（{@code max(version)} 对应整行；无版本行返回 {@code null}）。 */
    @Select("SELECT price_list_id, merchant_id, version, items, status, updated_by, created_at, updated_at "
            + "FROM price_list WHERE merchant_id = #{merchantId} ORDER BY version DESC LIMIT 1")
    PriceList selectLatestByMerchantId(@Param("merchantId") long merchantId);

    /** 版本更新历史（各版本整行，按版本倒序；调用方只取 version/updatedAt）。 */
    @Select("SELECT price_list_id, merchant_id, version, items, status, updated_by, created_at, updated_at "
            + "FROM price_list WHERE merchant_id = #{merchantId} ORDER BY version DESC")
    List<PriceList> selectHistoryByMerchantId(@Param("merchantId") long merchantId);
}