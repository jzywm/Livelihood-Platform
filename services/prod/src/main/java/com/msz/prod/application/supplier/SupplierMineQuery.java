package com.msz.prod.application.supplier;

import com.msz.prod.application.support.ReadFailureException;
import com.msz.prod.application.support.SupplierBindingResolver;
import com.msz.prod.pojo.bo.SupplierMineBinding;
import java.util.Objects;
import org.springframework.stereotype.Service;

/**
 * 本人供应商绑定查询用例（{@code GET /prod/suppliers/mine}）。
 *
 * <p>复用归属解析唯一落点 {@link SupplierBindingResolver#resolve(long)}：仅 ACTIVE 绑定生效；
 * 无绑定行或仅 DISABLED → {@code 403 + 2002}，且<b>只读</b>——不新建、不改写绑定行。</p>
 */
@Service
public class SupplierMineQuery {

    private final SupplierBindingResolver supplierBindingResolver;

    /**
     * @param supplierBindingResolver 归属解析链（唯一落点）
     */
    public SupplierMineQuery(SupplierBindingResolver supplierBindingResolver) {
        this.supplierBindingResolver = Objects.requireNonNull(supplierBindingResolver, "supplierBindingResolver");
    }

    /**
     * 解析当前账户的有效供应商绑定。
     *
     * @param accountId ACC 账户号（控制器从 {@code X-User-Id} 取出）
     * @return 绑定结果（仅 ACTIVE 绑定的 {@code supplierId}）
     * @throws ReadFailureException 无 ACTIVE 绑定（含无行、仅 DISABLED）→ {@code 403 + 2002}
     */
    public SupplierMineBinding load(long accountId) {
        return supplierBindingResolver.resolve(accountId)
                .map(SupplierMineBinding::new)
                .orElseThrow(() -> ReadFailureException.forbidden(
                        "account " + accountId + " 无有效（ACTIVE）供应商绑定"));
    }
}
