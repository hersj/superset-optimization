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
