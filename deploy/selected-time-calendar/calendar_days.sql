{#
Licensed to the Apache Software Foundation (ASF) under one
or more contributor license agreements. See the NOTICE file
for additional information regarding copyright ownership.
The ASF licenses this file to you under the Apache License,
Version 2.0 (the "License"); you may not use this file except
in compliance with the License. You may obtain a copy at
http://www.apache.org/licenses/LICENSE-2.0
Unless required by applicable law or agreed to in writing,
software distributed under the License is distributed on an
"AS IS" BASIS, WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND.
See the License for the specific language governing
permissions and limitations under the License.
#}
{# Count selected calendar days, including dates without shipment rows. #}
{% set predicate = get_time_filter('__TIME_COLUMN__', as_predicate=True) %}
{% set axis = namespace(present=false) %}
{% for c in (columns | default([], true)) + (groupby | default([], true)) %}
  {% if c == '__TIME_COLUMN__' or (c is mapping and c.get('sqlExpression') == '__TIME_COLUMN__') %}
    {% set axis.present = true %}
  {% endif %}
{% endfor %}
{% set buckets = {
  'P1D': ("DATE_TRUNC('day', MIN(__TIME_COLUMN__))", '1 day'),
  'P1W': ("DATE_TRUNC('week', MIN(__TIME_COLUMN__))", '1 week'),
  'P1W_SUN': ("DATE_TRUNC('week', MIN(__TIME_COLUMN__) + INTERVAL '1 day') - INTERVAL '1 day'", '1 week'),
  'P1M': ("DATE_TRUNC('month', MIN(__TIME_COLUMN__))", '1 month'),
  'P3M': ("DATE_TRUNC('quarter', MIN(__TIME_COLUMN__))", '3 months'),
  'P3M_FISCAL': ("DATE_TRUNC('quarter', MIN(__TIME_COLUMN__) - INTERVAL '3 months') + INTERVAL '3 months'", '3 months'),
  'P1Y': ("DATE_TRUNC('year', MIN(__TIME_COLUMN__))", '1 year'),
  'P1Y_FISCAL': ("DATE_TRUNC('year', MIN(__TIME_COLUMN__) - INTERVAL '3 months') + INTERVAL '3 months'", '1 year')
} %}
{% if axis.present and not (total_calendar_days | default(false)) %}
  {% set bucket, span = buckets[time_grain | default('P1D', true)] %}
  {% set bucket_start = '(' ~ bucket ~ ')::date' %}
  {% set bucket_end = '(' ~ bucket ~ " + INTERVAL '" ~ span ~ "')::date" %}
{% else %}
  {% set bucket_start = "'-infinity'::date" %}
  {% set bucket_end = "'infinity'::date" %}
{% endif %}
{% set selected = namespace(value=none, end='0001-01-01') %}
{% for f in get_filters('__TIME_COLUMN__') %}
  {% if f.op == 'TEMPORAL_RANGE' %}{% set selected.value = f.val %}{% endif %}
{% endfor %}
{% if predicate == '(false)' %}
  NULL::numeric
{% elif selected.value is not none and selected.value is not string %}
  NULLIF((0
  {% for r in selected.value | sort %}
    {% set parts = r.split(':') %}
    {% set start = (parts[0] | trim | to_datetime(format='%Y-%m-%d')).strftime('%Y-%m-%d') %}
    {% set end = (parts[1] | trim | to_datetime(format='%Y-%m-%d')).strftime('%Y-%m-%d') %}
    {% set start = [start, selected.end] | max %}
    {% if end > start %}
      + GREATEST(LEAST({{ bucket_end }}, DATE '{{ end }}') - GREATEST({{ bucket_start }}, DATE '{{ start }}'), 0)
    {% endif %}
    {% set selected.end = [end, selected.end] | max %}
  {% endfor %}
  ), 0)
{% else %}
  {% set tf = get_time_filter('__TIME_COLUMN__') %}
  {% if tf.from_expr and tf.to_expr %}
    NULLIF(GREATEST(LEAST({{ bucket_end }}, ({{ tf.to_expr }})::date)
      - GREATEST({{ bucket_start }}, ({{ tf.from_expr }})::date), 0), 0)
  {% else %}
    NULL::numeric
  {% endif %}
{% endif %}
