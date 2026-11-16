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

The compatible renderer selects column headers without changing the active sort;
use the dashboard sort menu for ascending, descending or default order. Drag a
column boundary to resize it, or double-click the boundary to fit formatted
content. Initial widths sample up to 20 rows; double-click checks the whole
column and totals. Widths are saved by stable column identity in the existing
personal layout JSON and are retained when saving a template, hiding columns or
reordering them. Adjusting a width creates a custom layout; it does not overwrite
a saved template slot. The freeze budget uses these actual widths.

Canvas updates retain the sheet, scroll offsets and expanded tree state. The
Canvas takes the space remaining after comparison notes and freeze warnings,
without a second outer scroll area. A custom facet accumulates desktop wheel
distance once per animation frame rather than dropping earlier events. Mobile
scrolling uses the SDK's existing touch behavior.

Missing numeric cells display `-` by default. The legacy saved NULL label
`待更新` also renders as `-`; it does not represent an active refresh. True zero
values retain their number/currency/percentage formatting. This is presentation
only: the original NULL and total/ratio aggregation semantics remain intact.
