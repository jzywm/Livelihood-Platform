package com.msz.prod.support;

import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

import com.msz.prod.repository.FavoriteMapper;
import com.msz.prod.repository.InquiryMapper;
import com.msz.prod.repository.ItemMapper;
import com.msz.prod.repository.SkuMapper;
import com.msz.prod.repository.SupplierBindingMapper;
import org.apache.ibatis.session.SqlSession;
import org.apache.ibatis.session.SqlSessionFactory;

/**
 * {@link SqlSessionFactory} 的测试替身：把 {@code openSession()} 固定接到同一个
 * {@link SqlSession} 替身，并按 Mapper 类型返回测试假件——与生产路径
 * {@code session.getMapper(XxxMapper.class)} 同形，用例代码无需为测试改结构。
 *
 * <p>{@code session.close()} 在 Mockito 替身上是空操作，可安全复用，正好覆盖
 * 「一次用例打开一个 session」的写法。</p>
 */
public final class FakeSessionFactory {

    private FakeSessionFactory() {
    }

    /**
     * 构建只认识 {@link ItemMapper} 与 {@link SupplierBindingMapper} 的会话工厂
     * （组 6 读接口只用到这两个 Mapper）。
     *
     * @param itemMapper    商品目录假件
     * @param bindingMapper 供应商绑定假件
     * @return 可注入用例的工厂替身
     */
    public static SqlSessionFactory of(ItemMapper itemMapper, SupplierBindingMapper bindingMapper) {
        return of(itemMapper, bindingMapper, new FakeSkuMapper());
    }

    /**
     * 构建认识 {@link ItemMapper} / {@link SupplierBindingMapper} / {@link SkuMapper} 的会话工厂
     * （组 6 读接口 + P-52 规格列表）。
     *
     * @param itemMapper    商品目录假件
     * @param bindingMapper 供应商绑定假件
     * @param skuMapper     规格假件
     * @return 可注入用例的工厂替身
     */
    public static SqlSessionFactory of(ItemMapper itemMapper, SupplierBindingMapper bindingMapper,
                                       SkuMapper skuMapper) {
        SqlSessionFactory factory = mock(SqlSessionFactory.class);
        SqlSession session = mock(SqlSession.class);
        when(factory.openSession()).thenReturn(session);
        when(session.getMapper(ItemMapper.class)).thenReturn(itemMapper);
        when(session.getMapper(SupplierBindingMapper.class)).thenReturn(bindingMapper);
        when(session.getMapper(SkuMapper.class)).thenReturn(skuMapper);
        return factory;
    }

    /**
     * 构建认识 {@link ItemMapper} + 秒杀两表 Mapper 的会话工厂（组 11 的秒杀用例与用例外的商品卡取数）。
     *
     * @param itemMapper     商品目录假件（活动内嵌 {@code item} 卡）
     * @param activityMapper 秒杀活动假件
     * @param skuMapper      秒杀活动库存假件
     * @return 可注入秒杀用例的工厂替身
     */
    public static SqlSessionFactory ofSeckill(ItemMapper itemMapper,
                                              com.msz.prod.repository.SeckillActivityMapper activityMapper,
                                              com.msz.prod.repository.SeckillSkuMapper skuMapper) {
        return ofSeckill(itemMapper, activityMapper, skuMapper, new FakeSupplierBindingMapper());
    }

    /**
     * 同上，但额外接上 {@link SupplierBindingMapper} —— 供秒杀用例装配
     * {@code CredSubjectResolver}（主体号解析点要读绑定表）。
     *
     * @param itemMapper     商品目录假件（活动内嵌 {@code item} 卡）
     * @param activityMapper 秒杀活动假件
     * @param skuMapper      秒杀活动库存假件
     * @param bindingMapper  供应商绑定假件（解析点读它判断「本域有无 ACTIVE 绑定」）
     * @return 可注入秒杀用例的工厂替身
     */
    public static SqlSessionFactory ofSeckill(ItemMapper itemMapper,
                                              com.msz.prod.repository.SeckillActivityMapper activityMapper,
                                              com.msz.prod.repository.SeckillSkuMapper skuMapper,
                                              SupplierBindingMapper bindingMapper) {
        SqlSessionFactory factory = mock(SqlSessionFactory.class);
        SqlSession session = mock(SqlSession.class);
        when(factory.openSession()).thenReturn(session);
        when(session.getMapper(ItemMapper.class)).thenReturn(itemMapper);
        when(session.getMapper(com.msz.prod.repository.SeckillActivityMapper.class)).thenReturn(activityMapper);
        when(session.getMapper(com.msz.prod.repository.SeckillSkuMapper.class)).thenReturn(skuMapper);
        when(session.getMapper(SupplierBindingMapper.class)).thenReturn(bindingMapper);
        return factory;
    }

    /**
     * 构建同时认识收藏/询价 Mapper 的会话工厂（组 8 的收藏与询价用例）。
     *
     * @param itemMapper    商品目录假件
     * @param bindingMapper 供应商绑定假件
     * @param favoriteMapper 收藏月表假件
     * @param inquiryMapper  询价单表假件
     * @return 可注入用例的工厂替身
     */
    public static SqlSessionFactory of(ItemMapper itemMapper, SupplierBindingMapper bindingMapper,
                                       FavoriteMapper favoriteMapper, InquiryMapper inquiryMapper) {
        SqlSessionFactory factory = mock(SqlSessionFactory.class);
        SqlSession session = mock(SqlSession.class);
        when(factory.openSession()).thenReturn(session);
        when(session.getMapper(ItemMapper.class)).thenReturn(itemMapper);
        when(session.getMapper(SupplierBindingMapper.class)).thenReturn(bindingMapper);
        when(session.getMapper(FavoriteMapper.class)).thenReturn(favoriteMapper);
        when(session.getMapper(InquiryMapper.class)).thenReturn(inquiryMapper);
        return factory;
    }
}