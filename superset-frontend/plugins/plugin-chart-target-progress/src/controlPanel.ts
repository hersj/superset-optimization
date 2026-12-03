import { t } from '@apache-superset/core/translation';
import {
  ControlPanelConfig,
  D3_FORMAT_OPTIONS,
  sharedControls,
} from '@superset-ui/chart-controls';

const optionalMetric = (label: string, description: string) => ({
  ...sharedControls.metric,
  label,
  description,
  validators: [],
});

const config: ControlPanelConfig = {
  controlPanelSections: [
    {
      label: t('Query'),
      expanded: true,
      controlSetRows: [
        [
          {
            name: 'groupby',
            config: {
              ...sharedControls.groupby,
              label: '分组维度（可选）',
              description:
                '留空显示单张汇总进度卡；选择维度（如项目部、店铺）自动拆分对比',
              multi: true,
              validators: [],
            },
          },
        ],
        [
          {
            name: 'actual_metric',
            config: {
              ...sharedControls.metric,
              label: '实际值指标',
              description: '当前实际完成值',
            },
          },
        ],
        [
          {
            name: 'baseline_metric',
            config: optionalMetric('底线目标（可选）', '底线档位刻度线与数值'),
          },
        ],
        [
          {
            name: 'target_metric',
            config: optionalMetric('达标目标（可选）', '达标档位刻度线与数值'),
          },
        ],
        [
          {
            name: 'challenge_metric',
            config: optionalMetric('挑战目标（可选）', '挑战档位刻度线与数值'),
          },
        ],
        [
          {
            name: 'badge_metric',
            config: optionalMetric(
              '右上角徽章指标（可选）',
              '留空时可自动显示档位状态徽章',
            ),
          },
        ],
        ['adhoc_filters'],
      ],
    },
    {
      label: '样式与布局',
      expanded: true,
      controlSetRows: [
        [
          {
            name: 'display_mode',
            config: {
              type: 'SelectControl',
              label: '分组展示形态',
              default: 'list',
              clearable: false,
              renderTrigger: true,
              choices: [
                ['list', '紧凑轨道行'],
                ['cards', '卡片网格'],
              ],
            },
          },
        ],
        [
          {
            name: 'scale_mode',
            config: {
              type: 'SelectControl',
              label: '轨道刻度比例',
              default: 'smart',
              clearable: false,
              renderTrigger: true,
              choices: [
                ['smart', '智能分段（防三档重叠）'],
                ['linear', '严格线性'],
              ],
            },
          },
        ],
        [
          {
            name: 'default_visible_count',
            config: {
              type: 'SelectControl',
              label: '未筛选时默认展示条数',
              default: '5',
              clearable: false,
              renderTrigger: true,
              choices: [
                ['0', '全部展示'],
                ['3', '前 3 项（可展开）'],
                ['5', '前 5 项（可展开）'],
                ['6', '前 6 项（可展开）'],
                ['10', '前 10 项（可展开）'],
              ],
            },
          },
        ],
        [
          {
            name: 'card_title',
            config: {
              type: 'TextControl',
              label: '卡内标题（单卡模式）',
              default: '',
              renderTrigger: true,
            },
          },
        ],
        [
          {
            name: 'hide_single_title',
            config: {
              type: 'CheckboxControl',
              label: '单卡隐藏卡内标题（复用看板标题）',
              default: false,
              renderTrigger: true,
            },
          },
        ],
        [
          {
            name: 'unit_suffix',
            config: {
              type: 'TextControl',
              label: '数值单位后缀',
              default: '',
              renderTrigger: true,
            },
          },
        ],
        [
          {
            name: 'value_format',
            config: {
              type: 'SelectControl',
              freeForm: true,
              label: '数值格式',
              default: ',.1f',
              choices: D3_FORMAT_OPTIONS,
              renderTrigger: true,
            },
          },
        ],
        [
          {
            name: 'badge_prefix',
            config: {
              type: 'TextControl',
              label: '徽章前缀文字',
              default: '',
              renderTrigger: true,
            },
          },
        ],
        [
          {
            name: 'badge_format',
            config: {
              type: 'SelectControl',
              freeForm: true,
              label: '徽章数值格式',
              default: '+,.1%',
              choices: D3_FORMAT_OPTIONS,
              renderTrigger: true,
            },
          },
        ],
        [
          {
            name: 'show_tier_badge',
            config: {
              type: 'CheckboxControl',
              label: '自动显示档位状态徽章',
              default: true,
              renderTrigger: true,
            },
          },
        ],
        [
          {
            name: 'baseline_label',
            config: {
              type: 'TextControl',
              label: '底线名称',
              default: '底线',
              renderTrigger: true,
            },
          },
          {
            name: 'target_label',
            config: {
              type: 'TextControl',
              label: '达标名称',
              default: '达标',
              renderTrigger: true,
            },
          },
          {
            name: 'challenge_label',
            config: {
              type: 'TextControl',
              label: '挑战名称',
              default: '挑战',
              renderTrigger: true,
            },
          },
        ],
        [
          {
            name: 'cards_per_row',
            config: {
              type: 'SelectControl',
              label: '卡片网格每行列数',
              default: '3',
              clearable: false,
              renderTrigger: true,
              choices: [
                ['auto', '自适应'],
                ['1', '每行 1 张'],
                ['2', '每行 2 张'],
                ['3', '每行 3 张'],
                ['4', '每行 4 张'],
              ],
            },
          },
        ],
        [
          {
            name: 'sort_by',
            config: {
              type: 'SelectControl',
              label: '分组排序',
              default: 'target_desc',
              clearable: false,
              renderTrigger: true,
              choices: [
                ['target_desc', '按达标目标降序'],
                ['actual_desc', '按实际值降序'],
                ['rate_desc', '按达成率降序'],
                ['rate_asc', '按达成率升序'],
                ['label_asc', '按名称升序'],
              ],
            },
          },
        ],
        [
          {
            name: 'show_summary_card',
            config: {
              type: 'CheckboxControl',
              label: '分组顶部增加汇总卡',
              default: false,
              renderTrigger: true,
            },
          },
        ],
      ],
    },
  ],
};

export default config;
