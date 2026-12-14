# 从 Vercel Blob 迁移互动数据

工具只读取旧 Blob。目标是已建表的独立 libSQL 数据库，历史数据在一次写事务中导入。预览环境和生产环境应使用不同的数据库、凭据和会话密钥。原存储曾被两种环境共用，历史对象没有可靠的环境标签，工具会保留全部记录。

## 操作前

- 在可信的本地终端运行。项目的 pnpm 脚本读取 `.env.local` 和当前进程环境。核对进程中是否已有同名变量，避免旧值优先。密钥不要出现在命令参数、提交记录或 CI 日志中。
- 盘点和备份需要旧公开存储对应的 `BLOB_READ_WRITE_TOKEN`。工具只调用 list 和 get。请避免同时设置其他环境的 Blob 身份配置。
- 用 `openssl rand -hex 32` 单独生成 `BLOB_BACKUP_SECRET` 并保存在密码管理器。应用的 `VISIT_HMAC_KEY` 需要另一个稳定的随机值，至少 32 个字符。同一目标从导入到日常运行都要保持该值不变。历史访问的会话标识只以 HMAC 形式写入数据库。
- 以下命令可独立完成离线演练。测试生成模拟数据并使用临时数据库，无需提供任何密钥。

```sh
node --import tsx --test tests/blob-migration.test.ts
```

## 1. 盘点、冻结、备份

```sh
pnpm blob:migrate inventory
```

盘点按页列出 `guestbook/notes/`、`visits/pages/`、`claps/projects/` 的对象数量，输出元数据摘要。每个点赞对象代表一个项目的总数。核对结果时不要把对象个数当成点赞总数。零字节目录标记会被跳过。

正式备份前，应暂停所有能写入旧存储的生产及预览部署，等待在途请求完成和公网缓存更新。新站点在完成核对前也应保持停写。先前完成的演练备份只作为参考。请使用新文件名保存冻结后的最终备份。

```sh
mkdir -p "$HOME/portfolio-backups"
snapshot="$HOME/portfolio-backups/interactions-$(date -u +%Y%m%dT%H%M%SZ).enc"
pnpm blob:migrate backup "$snapshot"
pnpm blob:migrate dry-run "$snapshot"
pnpm blob:migrate inventory
```

备份在下载前后各盘点一次，核对对象路径、大小、ETag 和数据格式。公开对象的缓存可能滞后，ETag 不一致时应等缓存更新后重做。两次清单一致仍无法替代停写。最后一次 inventory 摘要应与 backup 的摘要相同。遇到中断或摘要差异时请重新生成独立的最终备份。

新文件包含原始对象路径、正文、大小与 ETag，使用 scrypt 派生密钥和 AES-256-GCM 认证加密，文件权限最多为 0600，禁止覆盖已有文件。请把加密文件复制到另一处安全存储，密钥单独保管。确认 dry-run 能从备份成功解密并在内存库演练建表、导入、逐行核对。dry-run 使用一次性会话密钥，不连接正式数据库。

## 2. 初始化独立目标，导入，核对

本地演练可以使用 `INTERACTION_DB=local`，明确配置 `LOCAL_DB_PATH`，例如 `data/history-rehearsal.db`，并准备独立的 `VISIT_HMAC_KEY`。若备份来自生产，演练只能在获准保存真实留言的环境进行。

```sh
pnpm db:migrate
target="$(realpath data/history-rehearsal.db)"
pnpm blob:migrate import "$snapshot" --target "$target"
pnpm blob:migrate verify "$snapshot" --target "$target"
```

远程目标使用 `INTERACTION_DB=turso`、`TURSO_DATABASE_URL`、`TURSO_AUTH_TOKEN` 和应用正式使用的 `VISIT_HMAC_KEY`。从预期目标的管理控制台独立抄录主机名并替换下方示例。核对目标后再执行。切勿将生产备份导入公开预览环境。

```sh
target="your-database.turso.io"
pnpm db:migrate --target "$target"
pnpm blob:migrate import "$snapshot" --target "$target"
pnpm blob:migrate verify "$snapshot" --target "$target"
```

- import 只接受明确指定且与配置匹配的目标。首次导入保留留言 ID、作者、正文和时间，访问按页面与会话哈希去重，访问总数由数据库触发器计算。项目总数直接设为历史值。旧 Blob 里没有的已知项目初始为零，遇到未知项目则停止。
- 导入和提交前核对在同一事务中完成。完整匹配的非空目标可重复运行，输出 `imported: false`。若已有新留言、访问、点赞批次或其他差异，程序拒绝覆盖或合并。verify 只读核对所有明细和汇总，适合在开放写入前执行。
- 核对成功后，先完成只读页面和接口检查，再切换流量与写入。将旧 Blob 继续保留为只读回退来源。迁移程序不会删除旧公开对象，后续应单独安排旧对象的保留期限、访问限制和清理。

## 3. 失败与恢复

命令失败时退出码为 1。若连接在提交时中断，先运行 verify 确认实际状态。空目标可用同一份备份重试。数据有差异时保留现场，核对目标、会话密钥、最后一次盘点摘要和是否已有新写入。缺少表时检查 db:migrate 的执行目标。加密文件损坏时恢复离线副本，切勿跳过校验。

工具面向当前个人网站的数据量，清单、单份备份和比对数据在内存中处理，单个旧对象上限 64 KiB。若数量大到超出远程事务时长或请求大小，应保持停写并切换到经过演练的分批暂存方案。不可分次覆盖已经接收新数据的目标。

若新站尚未接收写入，可退回保留的旧版本和旧存储。新站已接收写入时，先再次冻结并备份新库，核对和迁回新增数据，再决定回退。直接切回旧存储会遗漏新增记录。
