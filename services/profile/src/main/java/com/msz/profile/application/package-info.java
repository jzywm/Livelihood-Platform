/**
 * 应用层：用例编排（Flow / Service），只调 domain 与 port，不直接接触 Servlet / JDBC / Redis。
 *
 * <p>画像查看与主动完善、四权操作、授权与审计查询、内部读契约的编排类落在本包（按子域再分子包）；
 * 本任务（G1）只建骨架与职责边界，业务类由后续任务补齐。</p>
 */
package com.msz.profile.application;