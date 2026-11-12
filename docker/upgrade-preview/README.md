# Superset 6.1.0 隔离升级预览

生产基线：前端 `4bcedffa412e13f9fa47f94ed6ef9a6e5bc7bf18`；实际后端另有 Jinja 有界日期和 SQL Lab 权限两处覆盖，已合入本分支。官方基础为 `c83fb2bb1dcfac41ac51bcebd82471f4a7180d18`。迁移全部自定义净变更，而非只挑最近提交。历史构建日志和 Compose 备份不属于功能源码，不打入新版。

## 必须保留的功能

- 中文前后端语言包、品牌和图片展示/保护。
- 个人三槽模板、默认模板、跨图表列顺序/显隐、行数限制和个人排序。
- 行小计、列总计按钮和持久化记忆；透视表格式、日均/比例和 NULL 语义。
- 日期筛选、自定义期间、财年/周粒度、对比、筛选记忆、级联筛选与选项加载优化。
- 柱状图 X/Y 指标、堆叠、矩阵、自动尺寸、滚动位置与选中状态。
- 混合图表、逻辑图例、颜色、历史虚线/虚柱样式和指标批量确认。
- 虚拟表格、大表渲染优化、查询比较缓存隔离和有界日期宏。
- 登录、SAML bootstrap、ERP 注册、普通用户权限、RLS 和 SQL Lab 403 语义。
- 4 条自定义 Alembic 迁移、51 条个人布局记录以及全部看板/图表/数据集/用户/角色。

## 构建和隔离边界

本机 Node 22 编译前端；服务器仅构建 Python 3.11 镜像，保持生产 Python 主次版本。构建上下文从已提交源码生成，另添加具有校验和的前端静态产物和中文 JSON/MO。镜像必须带提交标签，后续不向运行容器复制补丁。

`compose.yml` 使用独立元数据库 `superset_upgrade_610_20261112`、Redis、home 和 cookie，限制 Web 为 1 CPU/2 GiB。私有 ERP 配置继续使用服务器原文件的只读挂载，凭据在服务器生成的 0600 `preview.env` 中，不进入 Git。本阶段不启动 Beat，不切换生产。业务连接仅在副本添加只读连接选项并关闭 DML/CTAS/CVAS/上传。

先复制完整元数据结构和所有非 logs 数据，再在副本执行 `superset db upgrade` 和 `superset init`。用户已确认历史操作日志无需备份；正式发布的恢复演练及最终快照均排除 `public.logs` 数据，保留表结构和所有其他元数据。旧生产库不删除。

## 已有验证与限制

- 全部 131 个变更的前端测试文件已覆盖：原 7 个重点文件、124 个剩余文件；升级冲突导致的个人排序/刷新断言已修复。新增 6.1 兼容测试另行保留。
- 中文 4,759 条前端翻译与运行版本一致；后端 MO 已逐条读回验证。
- 类型检查与生产基线同为 205 条既有诊断；其中 Chart props 的错误首行因新属性变化，但根因仍为既有 `legacyChartTemplates` 类型遗漏。
- 既有失败：SKU 标签文件 5 项仍期待已撤销的历史 scatter 刻度，生产代码和测试逐字一致；日期轴模型 1 项测试仍期待旧的非时间列回退，生产函数和测试 AST 相同。保留现有运行语义，不为使旧测试通过而回退自定义行为。
- SQLite 布局 DAO 测试 4 通过；另外两个原有 PostgreSQL 测试已在隔离副本复用，仅使用临时用户记录，并发默认切换和锁 SQL 均通过。完整 TypeScript 基线并未全绿。
- 真实 HTTP 已逐项读回全部 11 位布局用户的模板；浏览器已验证小计开关与记忆、两图共享模板重排及刷新保留、普通柱状图堆叠、二维矩阵渲染、混合图双轴、图表新建/覆盖读回，以及筛选选项加载和勾选。临时图表、用户和认证材料均清理。
- 服务器内以升级前备份文本和只读事务对比：看板、图表、数据集、用户、角色、用户角色归属、RLS、两类个人布局全部原字段逐行一致；自定义角色未丢权限。
- 既有二维矩阵使用 custom series，忽略堆叠设置，其源码与生产逐字一致；普通柱状图堆叠已通过。这是旧限制，不作为本次升级修复或全功能通过的证据。

## 实机准备发现的兼容修正

Flask-AppBuilder 5.1 的公开 Model 与旧 SQLA 适配器的模型元数据不同，旧初始化方式使 `db.metadata` 为空，标准密钥轮换会跳过所有表。改为沿用 FAB 的兼容 session，并使用 Flask-SQLAlchemy 的标准模型绑定和表枚举；回归覆盖共享元数据、表枚举和加密字段发现。24 个相关后端测试文件重新运行：499 通过、2 个 PostgreSQL 用例跳过、仅原有日期轴断言失败。此修正只随新镜像进入隔离副本，未改生产。

预览 Web 固定使用 `172.18.0.8`。用户已授权并应用 `pg_hba-preview.conf` 的同库、同账号、单 IP 白名单，仅 reload，PostgreSQL 启动时间未变；未新增数据库或表权限。六个业务连接均已验证连通且事务只读。

服务器 `browser.Dockerfile` 的 QA 专用镜像在 1 CPU/1 GiB 下完成首次渲染，但多表交互触发一次 OOM。完整交互改为本机 Chrome 以副本临时账号正常登录，不导出服务器 Cookie。只记录布尔值和计数，不导出业务表格或原始截图；临时账号及其记录已删除。QA 镜像不作为 Web/Worker 发布镜像，本次不宣称性能提升。

## 保留既有内置角色授权

6.1 的 `superset init` 会从 `sql_lab` 移除生产已有的 `can_copy_clipboard/Superset`、`can_export_data/Superset`、`can_read/Theme`。为保留已有行为，每次初始化后执行本目录 `restore_legacy_role_permissions.py`：默认只打印缺失数量，核对后加 `--apply` 恢复这三项；只引用现有角色和现有权限，不创建额外权限。`--database` 必须与当前连接目标相同，仅接受本次预览、演练和新生产库。

## 正式发布

生产仍使用既有 ERP 配置、业务连接、Redis、home/data 卷及三个服务的固定 IP。使用预览验证过的同一不可变应用镜像；生产不使用预览的只读连接修改或独立密钥。新版应用读取最新恢复的 `superset_610_20261112`，旧 `superset` 元数据库保持原状，避免在旧库上原地迁移。所有私有环境文件只在服务器生成。

1. `capture_production_runtime.py` 默认检查三服务，`--apply` 写入 0600 原始/新版环境文件、旧镜像/挂载的 `rollback.compose.json`。仅将新版环境的元数据库名改为本次新库，镜像自带 Python 环境优先。
2. `snapshot_metadata.py --phase rehearsal` 先检查目标，`--apply` 备份并恢复到专用演练库；`verification.compose.yml` 的 metadata-check 负责升级、初始化和权限保留，在原密钥下核实连接、配置和布局。worker 服务仅消费预览 Redis，验证异步 SQL 和报告调度；不调度 ERP 注册测试。
3. 记录并排空生产任务，经 Compose 停止旧 Beat、Web、Worker；`snapshot_metadata.py --phase production --apply` 仅允许三服务停写后执行。最终快照恢复到新的生产元数据库，重复升级、初始化、权限保留和元数据比对。
4. 停止预览以释放资源；使用 `production.compose.yml`、`-p superset`，只重建三个应用服务，不重建 PostgreSQL/Redis，不删除卷。Web、Worker、Beat 的命令显式指定，移除旧的整个 `/app/docker` 代码挂载；原私有 ERP 文件仍为只读挂载。
5. 验收真实入口、模板/权限、图表请求和正常后台周期，并核对 PID、镜像 digest 和错误日志。失败时先停止新三服务，使用服务器私有的 rollback.compose.json 恢复旧镜像和原数据库环境；新库保留用于定位，不删除用户记录。

公开仓库 master 已按公开化规则排除私有功能和运维内容；本次完整生产版本只进入服务器私有发布库，合并到该库的生产主线，不推送公开 GitHub 仓库。


## 升级后的修复与 MCP

独立修复分支包含空审计时间兼容、筛选器中文补齐和看板目录说明/图表概览。悬停或键盘聚焦 200 ms 后，只预取看板和图表定义；配置最多保留三张看板、60 秒，打开页面消费同一请求。用户离开后跳过排队项，不提前执行图表数据 SQL。用途说明读取现有 description；缺少说明时只展示标题内已有口径，不生成业务解释。

使用 post-upgrade.Dockerfile 从已上线镜像构建新的 Web/Worker/Beat 镜像，不执行迁移、初始化或重建元数据库。mcp.Dockerfile 为独立 MCP 服务增加 fastmcp 3.1.0，保持主应用依赖。mcp.compose.yml 与 production.compose.yml 合并运行，MCP 固定 IP 172.18.0.10，仅绑定宿主机 127.0.0.1:5008，经 superset.kakanuo.com 的 HTTPS /mcp 入口提供 Streamable HTTP。

MCP 使用现有 /api/v1/security/login 的个人 access_token，客户端配置 Authorization: Bearer <access_token>。保持原有令牌有效期；过期后由客户端重新登录/刷新，不创建共享管理员凭据。刷新令牌、停用/不存在账号、缺少鉴权提供器均拒绝。工具权限沿用账号当前 RBAC，数据访问按相应图表/数据集权限核验。桌面客户端接入不提供 OAuth 网页登录。

configure_mcp_tls.py 默认 dry-run，--apply 分别安装 HTTP 证书校验路径和已签发证书的 HTTPS 代理；检查 nginx -t 成功才 reload，失败恢复配置。证书工具使用 certbot.Dockerfile 的独立 Python 环境，certbot.compose.yml 的私有目录保存证书和账户，不进入源码。superset-mcp-certificate.timer 每天检查续期，只有证书更新后 reload 代理。正式发布前记录旧镜像和配置，先通过隔离环境验收，再切换服务并验证真实 RLS、中文、目录预取和 MCP 多用户权限。
