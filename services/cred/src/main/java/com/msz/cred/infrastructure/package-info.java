/**
 * 技术实现层：端口实现、外部 HTTP 调用、Redis、加密、Web 横切过滤器等。
 * 只被 config 装配、被 application 以端口接口使用，不反向依赖 controller。
 */
package com.msz.cred.infrastructure;