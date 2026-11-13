# AntV S2 pivot for Superset 6.1

Uses the official MIT-licensed `@antv/s2` 2.7.1 Canvas renderer. Registered as
`antv_s2_pivot`; the existing pivot visualization is unchanged. Shares the local
pivot query, metric layout, date formatting, NULL handling and period comparison
pipeline. Dashboard dynamic grouping changes the S2 row dimensions.

The first release deliberately disables S2 frontend totals/subtotals: SQL cells
can contain ratios and distinct counts that must not be summed again. Existing
pivot totals, personal templates and frozen-column UI remain in the original
pivot type; they are not migrated automatically to this new chart.

Focused checks: `src/transformProps.test.ts`, dashboard dynamic grouping tests,
production webpack build, then real Explore/dashboard Canvas and filter checks.
The showcase setup script defaults to a dry run and only writes its marked
showcase dashboard when explicitly passed `--apply`. It reuses dataset 184's
existing metrics and access controls, without changing RLS or existing boards.

For existing `pivot_table_v2` charts, `pivot_renderer: s2` selects the compatible
Canvas renderer while retaining the chart ID and original query, Explore controls,
personal template library and remembered summary controls. It reuses PivotData's
ratio/calendar/NULL aggregators, number rules, colors and personal ordering.
Compact unpivot records retain dimensions and aggregation components without
copying every queried metric into every cell record. Frozen metric boundaries and
Excel export use the existing editor/menu. HTML cells and partial row-header freeze
boundaries keep the native table renderer because S2 cannot represent them exactly.
If frozen columns exceed the viewport, the compatible renderer temporarily limits
the frozen area to leave a full data column scrollable. The saved boundary is kept
and is restored as space becomes available on resize.
The separate `antv_s2_pivot` type remains the basic, independent renderer described
above.
