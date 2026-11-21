package com.msz.cred.application.port;

import java.util.List;

/**
 * EMP 雇佣履历只读端口。履历权威在 EMP；本阶段 stub 返回空列表，
 * 不发起真实网络请求；真实接口定义后替换。
 */
public interface EmpPort {

    /** 按人员档案号读取雇佣履历摘要。 */
    List<String> employmentHistory(String personId);
}