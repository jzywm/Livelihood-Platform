package com.msz.prod.support;

import org.springframework.beans.factory.ObjectProvider;
import org.springframework.beans.factory.support.DefaultListableBeanFactory;

/**
 * {@link ObjectProvider} 的测试构造器：让「有/无 Bean」两种装配都走真实的 Spring 解析路径，
 * 而不是给用例塞 {@code null} 或自写桩。
 *
 * <p>用途：{@code ItemSubmitFlow} 的可选依赖（AICORE 端口、Redis 原语）用 {@code ObjectProvider}
 * 表达「拿得到才用」——测试既需要「装配了就写 {@code prod:aicore:task:{itemId}}」，也需要
 * 「没装配就跳过且不阻断上架受理」。{@link DefaultListableBeanFactory} 的
 * {@code getBeanProvider(...)} 正是生产环境的同一实现。</p>
 */
public final class BeanProviders {

    private BeanProviders() {
    }

    /**
     * 有一个实例的 provider。
     *
     * @param type     依赖类型
     * @param instance 实例（注册为单例）
     * @param <T>      类型
     * @return 解析到该实例的 provider
     */
    public static <T> ObjectProvider<T> present(Class<T> type, T instance) {
        DefaultListableBeanFactory factory = new DefaultListableBeanFactory();
        factory.registerSingleton("test-" + type.getSimpleName(), instance);
        return factory.getBeanProvider(type);
    }

    /**
     * 空 provider（模拟未装配 / stub profile）。
     *
     * @param type 依赖类型
     * @param <T>  类型
     * @return {@code getIfAvailable()} 返回 {@code null} 的 provider
     */
    public static <T> ObjectProvider<T> absent(Class<T> type) {
        return new DefaultListableBeanFactory().getBeanProvider(type);
    }
}