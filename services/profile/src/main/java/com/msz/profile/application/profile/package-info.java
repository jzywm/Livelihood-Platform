/**
 * 画像域应用子包：查看与主动完善（{@code GET|PUT /profile/me}）的用例编排与视图装配。
 *
 * <p>本包只依赖 {@code pojo}、{@code repository}、{@code domain} 与平台公共件，不接触 Servlet /
 * JDBC（07 号应用层口径）；用例的事务边界与审计写入点见 {@code ProfileMeService}。</p>
 */
package com.msz.profile.application.profile;