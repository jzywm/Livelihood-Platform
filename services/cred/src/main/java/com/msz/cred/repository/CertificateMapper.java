package com.msz.cred.repository;

import com.msz.cred.pojo.entity.Certificate;
import java.util.List;
import org.apache.ibatis.annotations.Insert;
import org.apache.ibatis.annotations.Param;
import org.apache.ibatis.annotations.Select;
import org.apache.ibatis.annotations.Update;

/**
 * {@code certificate} 表注解式 Mapper（`er.md` §6.6 / §7.6，证照上传与核验记录、不分片）。
 *
 * <p><b>无密文列</b>：证照图像只存 OSS 对象键（{@code file_url}），不落媒体原文；
 * {@code ocr_result} 是 JSON 文本（{@link String} 往返）。健康证等敏感件由「仅存对象键 +
 * OCR 结果只留脱敏识别值」承载（`er.md` §7.6「安全」）。</p>
 *
 * <p><b>多态主体</b>：{@code subject_type}（MERCHANT/PERSON）+ {@code subject_id} 是逻辑关联，
 * 不建外键；{@code idx_subject(subject_type, subject_id)} 支撑按主体查证照。</p>
 */
public interface CertificateMapper {

    /** 证照逐张插入（11 列逐列对齐 `er.md` §6.6）。 */
    @Insert("INSERT INTO certificate (certificate_id, subject_type, subject_id, cert_type, cert_name, "
            + "file_url, ocr_result, audit_status, cert_status, valid_to, created_at, updated_at) VALUES ("
            + "#{certificateId}, #{subjectType}, #{subjectId}, #{certType}, #{certName}, #{fileUrl}, "
            + "#{ocrResult}, #{auditStatus}, #{certStatus}, #{validTo}, #{createdAt}, #{updatedAt})")
    int insert(Certificate certificate);

    /**
     * 更新单张证照的核验/状态/有效期与对象键（档案维护时替换证照）。
     *
     * @return 受影响行数；0 = 证照不存在（应用层先校验归属）
     */
    @Update("UPDATE certificate SET cert_name = #{certName}, file_url = #{fileUrl}, "
            + "ocr_result = #{ocrResult}, audit_status = #{auditStatus}, cert_status = #{certStatus}, "
            + "valid_to = #{validTo}, updated_at = #{updatedAt} WHERE certificate_id = #{certificateId}")
    int update(Certificate certificate);

    /** 按主体查证照列表（{@code idx_subject}；一店一档 / 人员档案聚合）。 */
    @Select("SELECT certificate_id, subject_type, subject_id, cert_type, cert_name, file_url, ocr_result, "
            + "audit_status, cert_status, valid_to, created_at, updated_at "
            + "FROM certificate WHERE subject_type = #{subjectType} AND subject_id = #{subjectId} "
            + "ORDER BY certificate_id ASC")
    List<Certificate> selectBySubject(@Param("subjectType") String subjectType,
                                      @Param("subjectId") long subjectId);
}