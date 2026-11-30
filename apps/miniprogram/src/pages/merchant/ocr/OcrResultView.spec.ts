/**
 * P-08 结果区三档处理态渲染单测(任务 2.9;R9:未启动后端,用单测等价覆盖「点验」)。
 *
 * 断言三档各自渲染:档位文案 / 动作按钮 / 字段置信度标注;
 * 并断言组件不会自己触发任何处理(只有点击才 emit,R-05/C8)。
 */

import { describe, expect, it } from 'vitest'
import { mount } from '@vue/test-utils'
import OcrResultView from './OcrResultView.vue'
import { buildOcrResultViewModel } from './ocr'
import type { OcrHandling } from './ocr'
import type { OcrTask } from './ocr-data'

const TASK_ID = 'task_2026019f2e7c1a3b4d5e6f7a8b9'

const buildTask = (confidence: number): OcrTask => ({
  taskId: TASK_ID,
  type: 'OCR',
  status: 'SUCCEEDED',
  createdAt: '2026-01-15T10:30:00Z',
  finishedAt: '2026-01-15T10:30:05Z',
  result: {
    fields: [
      { fieldName: '名称', value: '民生甄选', confidence },
      { fieldName: '有效期至', value: '2027-01-01', confidence: 0.99 },
    ],
    matchResult: {
      validity: 'VALID',
      categoryMatch: true,
      summary: '证照在有效期内，经营范围与申报类目一致',
    },
  },
})

const mountView = (confidence: number, handling: OcrHandling = 'pending') =>
  mount(OcrResultView, {
    props: {
      view: buildOcrResultViewModel(buildTask(confidence)),
      handling,
      correctionDraft: {},
      correctionMessage: '',
      correctionSubmitting: false,
    },
  })

describe('三档置信度 → 三种处理态(0.95 / 0.75 / 0.4)', () => {
  it('0.95 渲染「可直接采纳」+「采纳结果」按钮', () => {
    const wrapper = mountView(0.95)

    expect(wrapper.find('[data-region="result"]').attributes('data-tier')).toBe('direct')
    expect(wrapper.find('.ocr-result__tier').text()).toBe('可直接采纳')
    expect(wrapper.find('.ocr-result__action--adopt').text()).toBe('采纳结果')
    expect(wrapper.find('.ocr-result__action--confirm').exists()).toBe(false)
    expect(wrapper.find('.ocr-result__action--correct').exists()).toBe(false)
  })

  it('0.75 渲染「需确认」+「确认无误」按钮', () => {
    const wrapper = mountView(0.75)

    expect(wrapper.find('[data-region="result"]').attributes('data-tier')).toBe('confirm')
    expect(wrapper.find('.ocr-result__tier').text()).toBe('需确认')
    expect(wrapper.find('.ocr-result__action--confirm').text()).toBe('确认无误')
    expect(wrapper.find('.ocr-result__action--adopt').exists()).toBe(false)
    expect(wrapper.find('.ocr-result__action--correct').exists()).toBe(false)
  })

  it('0.4 渲染「需纠错」+ 逐字段纠错输入 +「提交纠错」按钮', () => {
    const wrapper = mountView(0.4)

    expect(wrapper.find('[data-region="result"]').attributes('data-tier')).toBe('correct')
    expect(wrapper.find('.ocr-result__tier').text()).toBe('需纠错')
    expect(wrapper.find('.ocr-result__action--correct').text()).toBe('提交纠错')
    expect(wrapper.find('.ocr-result__action--adopt').exists()).toBe(false)
    expect(wrapper.find('.ocr-result__action--confirm').exists()).toBe(false)
    expect(wrapper.findAll('.ocr-result__input')).toHaveLength(2)
  })
})

describe('AI 只标记不决策(R-05/C8)', () => {
  it('页面文案明确「不自动采纳、不替你提交」', () => {
    for (const confidence of [0.95, 0.75, 0.4]) {
      expect(mountView(confidence).find('.ocr-result__redline').text()).toContain('AI 只标记')
    }
  })

  it('挂载与渲染本身不 emit 任何处理动作', () => {
    for (const confidence of [0.95, 0.75, 0.4]) {
      const wrapper = mountView(confidence)
      expect(wrapper.emitted('adopt')).toBeUndefined()
      expect(wrapper.emitted('confirm')).toBeUndefined()
      expect(wrapper.emitted('submit-corrections')).toBeUndefined()
    }
  })

  it('只有点击对应档位的按钮才 emit 该档动作', async () => {
    const direct = mountView(0.95)
    await direct.find('.ocr-result__action--adopt').trigger('click')
    expect(direct.emitted('adopt')).toHaveLength(1)
    expect(direct.emitted('confirm')).toBeUndefined()

    const confirm = mountView(0.75)
    await confirm.find('.ocr-result__action--confirm').trigger('click')
    expect(confirm.emitted('confirm')).toHaveLength(1)

    const correct = mountView(0.4)
    await correct.find('.ocr-result__action--correct').trigger('click')
    expect(correct.emitted('submit-corrections')).toHaveLength(1)
  })

  it('纠错输入只上抛字段改动，不自行提交', async () => {
    const wrapper = mountView(0.4)
    await wrapper.findAll('.ocr-result__input')[0]?.setValue('民生甄选（更正）')

    expect(wrapper.emitted('update-correction')).toEqual([['名称', '民生甄选（更正）']])
    expect(wrapper.emitted('submit-corrections')).toBeUndefined()
  })
})

describe('处理完成后的画面状态', () => {
  it('已采纳时不再显示该档动作，改为展示处理说明', () => {
    const wrapper = mountView(0.95, 'adopted')

    expect(wrapper.find('.ocr-result__action--adopt').exists()).toBe(false)
    expect(wrapper.find('.ocr-result__handled').text()).toContain('已采纳')
  })

  it('纠错已提交时展示待复核说明', () => {
    const wrapper = mountView(0.4, 'corrected')

    expect(wrapper.find('.ocr-result__action--correct').exists()).toBe(false)
    expect(wrapper.find('.ocr-result__handled').text()).toContain('已提交纠错')
  })

  it('逐字段标注置信度，最差字段决定整单处理态', () => {
    const wrapper = mountView(0.4)
    const rows = wrapper.findAll('.ocr-result__field')

    expect(rows.map((row) => row.attributes('data-field-tier'))).toEqual(['correct', 'direct'])
    expect(wrapper.find('.ocr-result__confidence').text()).toBe('最低置信度 40.0%')
  })
})
