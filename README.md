# Yuanle Yao 个人网站 V3.1

基于 Next.js 16 App Router、React 19、TypeScript 和 Tailwind CSS。首页、技能、经历、项目和 Lab 都预生成中英文页面。点赞、留言和访问统计通过同一应用的 API 读写 libSQL。互动服务不可用时，访客仍可阅读作品集正文。

## 本地运行

使用 Node.js 22.17.0 和 pnpm 11.9.0。在项目根目录执行以下命令。已有 `.env.local` 时保留原文件，参照 [.env.example](.env.example) 补齐配置。

```sh
pnpm install --frozen-lockfile
cp -n .env.example .env.local
openssl rand -hex 32
```

首次配置时将生成的随机值填入 `.env.local` 中的 `VISIT_HMAC_KEY`。已有数据库应沿用原密钥。确认 `INTERACTION_DB=local`，再初始化数据库并启动开发服务器。

```sh
pnpm db:migrate
pnpm dev
```

访问 [localhost:3000](http://localhost:3000)。本地默认使用独立的 `data/interactions.db`。数据库迁移可重复执行，应用不会自动导入旧的 `data/portfolio.db` 或 Blob 历史记录。

| 配置项 | 用途 |
| --- | --- |
| `INTERACTION_DB` | 本地文件使用 `local`，Vercel 使用 `turso` |
| `LOCAL_DB_PATH` | 本地数据库文件路径，Vercel 环境禁用文件库 |
| `TURSO_DATABASE_URL`、`TURSO_AUTH_TOKEN` | 远程库连接地址和访问令牌，仅供服务端使用 |
| `VISIT_HMAC_KEY` | 至少 32 个字符，用于访问会话去重。每个环境独立生成，同一数据库导入和运行时保持一致 |

不要提交环境文件、密钥、数据库或迁移备份。

## 代码结构

- `src/app/(site)/[lang]/` 生成双语页面。`src/proxy.ts` 根据 `lang` Cookie 选择语言，保留原有公开 URL，默认英文。
- [portfolio-data.ts](src/lib/portfolio-data.ts) 保存双语作品集资料。`src/components/` 负责页面组件与浏览器交互。
- `src/app/api/` 处理互动请求。[数据库客户端](src/lib/db/client.ts)选择存储，[迁移脚本与表结构](src/lib/db/schema.ts)维护数据版本、唯一约束和计数触发器。

## 回归测试

```sh
pnpm lint
pnpm typecheck
pnpm test
pnpm build
pnpm exec playwright install chromium
pnpm test:browser
```

已安装对应版本的 Chromium 时可跳过安装。浏览器测试使用刚生成的生产构建、临时本地库和独立端口，覆盖双语首屏、移动导航、长按点赞、留言分页及接口故障降级。手动检查生产构建可运行 `pnpm start`。

## Vercel 部署与数据切换

**当前范围仅为 `codex/v3-1-turso-preview` 分支的 Preview。** 该环境已连接独立的 Turso Starter 免费数据库，使用 `INTERACTION_DB=turso`。配置完整时，Preview 构建会自动初始化预览库。缺少必要配置时互动接口返回 503。旧 Blob 绑定仍保留，V3.1 运行时没有 Blob 回退路径，只有历史迁移工具会读取旧存储。

`main` 对应生产站点。预览构建不会迁移生产数据。本次无需合并到 `main` 或提升预览部署。未来正式切换时按[历史数据迁移说明](docs/blob-migration.md)分步执行。

1. 准备独立生产库和密钥。暂停旧存储的所有写入，完成分页盘点、加密备份与离线演练。
2. 手动执行 `pnpm db:migrate --target <生产库主机名>` 建表，再用 `pnpm blob:migrate` 的 `import` 和 `verify` 子命令导入并核对。预览数据不要带入生产。
3. 核对通过后再发布生产版本、切换流量并开放写入。保留上一版部署及旧存储。
4. 回滚前检查新库写入。尚无新增数据时可恢复旧版本和旧存储。已有新增数据时先停写、备份并迁回增量，再切换。
