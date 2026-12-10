# 本地后端纯净测试

前端接口行为以 Java 后端为准。本地联调使用当前仓库根目录的 `.backend/`。后端源码、部署编排、测试账号配置、数据库及对象存储数据都放在这里，由 Git 忽略。Vite 通过仓库根目录下同样被忽略的 `.env.backend.local` 符号链接读取本地模式配置。[开发约定](./development.md)

## 获取源码

Java 后端的默认分支是 `dev-single`。在前端仓库根目录执行以下命令。[kongying-tavern/genshin-cloud-api](https://github.com/kongying-tavern/genshin-cloud-api)

```bash
mkdir -p .backend
git clone --branch dev-single --single-branch \
  https://github.com/kongying-tavern/genshin-cloud-api.git .backend/genshin-cloud-api
git -C .backend/genshin-cloud-api rev-parse --short HEAD
```

已有源码时，先用 `git -C .backend/genshin-cloud-api status --short --branch` 和 `git -C .backend/genshin-cloud-api remote get-url origin` 确认版本和来源。编排按检出的源码构建，初始配置基于 `2b587f6f`。

协议比对任务可将 Rust 后端另行克隆到 `.backend/genshin-cloud-rust`。[kongying-tavern/genshin-cloud-rust](https://github.com/kongying-tavern/genshin-cloud-rust)

## 启动与验证

准备 Docker Engine、Docker Compose、Bash、`flock`、OpenSSL、Python 3 和支持 `--aws-sigv4` 的 curl。运行前端时使用仓库指定的 Node.js 和 pnpm 版本。

```bash
.backend/deploy up
.backend/deploy smoke
.backend/frontend dev
```

| 用途 | 默认地址 |
| --- | --- |
| Java 网关 | `http://127.0.0.1:11080` |
| Socket.IO | `http://127.0.0.1:11080/ws` |
| 图片对象存储 | `http://127.0.0.1:11090/images/` |
| 前端开发服务 | `http://127.0.0.1:9001` |

`BACKEND_PORT` 变更后，运行部署和前端命令时传入相同端口。`BACKEND_S3_PORT` 和 `FRONTEND_PORT` 分别控制对象存储、前端服务的端口。

首次构建会下载 Maven 依赖，若本机访问 Maven Central 较慢，可通过 `BACKEND_MAVEN_REPOSITORY` 指定可访问的 Central 镜像。

前端使用独立的 `backend` 模式，请求经 `/api-backend` 代理到回环地址。运行 `.backend/frontend test` 会先用本地账号通过网关登录并读取用户信息，再执行 `api-integration` 项目。集成用例会写入测试库。默认的底图和系统配置归档仍使用公开静态资源，完全离线时需将 `.backend/.env.backend.local` 中的资源地址指向兼容的本地静态服务。

| 测试用途 | 用户名 | 口令 |
| --- | --- | --- |
| OAuth Basic 客户端 | `local-client` | `local-client-password` |
| 本地管理员 | `local-admin` | `local-admin-password` |

## 停止与重置

- `.backend/deploy ps` 查看容器状态，`.backend/deploy logs api-core api-gateway` 查看服务日志。
- `.backend/deploy down` 停止容器并保留本地数据，下次 `up` 继续使用同一测试库。
- `.backend/deploy reset` 删除当前工作区的 PostgreSQL 数据、上传对象和测试签名密钥，再重新初始化并启动。业务表回到空白，OAuth 客户端与管理员夹具会重新写入。需同时隔离浏览器存储时，使用新的浏览器上下文或切换 `FRONTEND_PORT`。

## 在新工作区恢复编排

新 checkout 中先克隆源码，再在 `.backend/` 中恢复下面的本地文件。Compose 项目按工作区路径区分，网关及对象存储只绑定回环地址，其他服务通过 Docker 网络连接。

| 路径 | 内容 |
| --- | --- |
| `Dockerfile`、`compose.yaml` | 从 Java 源码用 JDK 11 和 Maven 的 `dev` profile 构建 `api-core`、`api-gateway`。同时启动 PostgreSQL 15、Nacos 2.3.0 和 S3 兼容对象存储 RustFS 1.0.6。 |
| `patches/empty-icon-list.patch` | 图标列表为空时跳过分类关联查询，避免上游版本预热图标缓存时产生 PostgreSQL 的 `IN ()`。仅在构建镜像时应用，后端源码 checkout 保持原样。 |
| `patches/direct-s3-credentials.patch` | 让 Java 的 MinIO 客户端使用本地 S3 密钥签名，供直连对象存储时查询存储桶和上传图片。在镜像构建时应用。 |
| `application-local.yml` | 配置内网服务名、数据库 `genshin_map` 和同名 schema、网关读取本地 API 的 JWKS、Socket.IO `/ws`、`images` 存储桶及本地 DSP 配置。 |
| `init/01-schema.sql` | 根据上游 `database/pdmaner/空荧酒馆后厨.pdma.json` 的 PostgreSQL 模型和 Java 实体生成表及索引。该版本模型中的 `score_stat` 需按 Java 实体补上 `user_id`。 |
| `init/02-fixtures.sql` | 初始化本文的 OAuth 客户端和管理员。密码用 Spring Security 的 `{bcrypt}` 格式，OAuth grant 开启 `password,refresh_token`，管理员角色采用 Java `RoleEnum` 的序号 `0`。 |
| `deploy`、`run/` | 部署入口与运行数据。首次启动用上游 `scripts/generate-oauth2-jks.sh` 生成测试签名库，生成独立的 DSP 密钥，将 SQL 挂载到 PostgreSQL 的 `/docker-entrypoint-initdb.d`，并创建允许浏览器跨域读取的 `images` 桶。 |
| `frontend`、`.env.backend.local` | 基于开发模板配置 `backend` 模式。开发经 Vite 代理访问本地后端，接口集成使用回环 HTTP 地址和本文的测试账号。[开发模板](../.env.development.example) |

上游 `docker/composer/`、`docker/config/api/` 和 `docker/.env.example` 描述 Java 服务的构建产物、依赖和配置项。更新后端版本时，核对 Java 实体与模型，再用新数据目录验证密码登录、受保护接口、WebSocket 和上传读取路径。
