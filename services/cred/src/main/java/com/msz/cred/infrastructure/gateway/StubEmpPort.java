package com.msz.cred.infrastructure.gateway;

import com.msz.cred.application.port.EmpPort;
import java.util.List;

/**
 * EMP 履历端口 stub：返回空列表，不发起网络请求；真实接口定义后替换。
 */
public final class StubEmpPort implements EmpPort {

    @Override
    public List<String> employmentHistory(String personId) {
        return List.of();
    }
}