# TMDB Proxy - EdgeOne Makers（边缘函数）版本

移植自本仓库 `main` 分支的 Cloudflare Workers 版本（`worker.js`），功能对齐：图片代理、API 代理、404 伪装、CORS、`/3/configuration` 图片地址重写。原 CF Workers 版本保留在 `main` 分支。

## 目录结构

```
edge-functions/
├── index.js            # 核心逻辑：onRequest(context)
└── [[default]].js      # catch-all 入口，接住 /t/p/*、/3/* 等所有路径
```

## 部署

### 方法 1：EdgeOne Pages 控制台（Git 导入）

1. 登录 [腾讯云 EdgeOne Pages 控制台](https://console.cloud.tencent.com/edgeone/pages)，创建项目 → 导入 Git 仓库
2. 选择本仓库的 `edgeone` 分支，框架预设选「其他 / 无框架」，无需构建命令，根目录即项目根目录
3. 部署完成后 **绑定自己的域名**（带 `eo_token` 的 `edgeone.run` 预览地址会过期，且国内访问受限，不能直接填进 MoviePilot）
4. 在「域名管理 → HTTPS 配置」申请免费证书，等待生效

### 方法 2：EdgeOne CLI

```bash
cd CF-TMDB-Proxy-EdgeOne   # 含 edge-functions/ 的目录
edgeone makers deploy
```

## 在 MoviePilot 中使用

- **代理地址** 填 `https://你的域名`（不要带 `api_key`，key 走独立字段）
- **TMDB API Key** 填在你自己的 MoviePilot 里（自定义 API：https://www.themoviedb.org/settings/api 申请），MP 会把 `api_key` 拼进请求带到代理
- 记得把代理域名加入 MP 的 **系统 → 高级设置 → 安全域名**（网络 → 安全域名），保存后重启 MP
- 图片地址 `/t/p/{size}/{path}` 按 TMDB 官方路径使用，不需要 key

> **为什么没有 TMDB_API_KEY 环境变量自动注入**
>
> 代理地址是公开可访问的。如果把 key 配成平台环境变量、无 key 请求也直接回源，任何知道地址的人都能免费用掉你的 key。
> 所以本项目**只认请求自带的 key**（`X-API-Key` 请求头 / `api_key` / `key` 查询参数），不带 key 的 `/3/*` 请求返回 404 伪装页。也不要把 `.env` 提交到仓库（已加入 `.gitignore`）。

## 端点

| 路径 | 说明 | 缓存 |
|---|---|---|
| `/t/p/{size}/{path}` | 图片代理 → `image.tmdb.org` | `Cache-Control: public, max-age=604800, immutable`（7 天） |
| `/3/{endpoint}?api_key=...` | API 代理 → `api.tmdb.org`；`configuration` 的 `images.base_url/secure_base_url` 改写为代理域名 `/t/p/` | `configuration` 1h、`search` 5min、`popular` 30min、其余 10min |
| `/health`、`/ping` | 健康检查（200 JSON） | — |
| `/admin/status` | 带 32 位 key 时返回状态信息 | — |
| `/` 及其它 | 404 伪装页，隐藏服务 | — |

## 与 Cloudflare Workers 版本的主要差异

| 原版（CF Workers） | EdgeOne 版 |
|---|---|
| `export default { fetch(request, env, ctx) }` | `export default onRequest(context)`，路由用 `edge-functions/[[default]].js` |
| `fetch(url, { cf: { cacheTtl, polish, mirage } })` | 去掉 `cf` 参数，缓存由 `Cache-Control` 控制 |
| `request.cf.country`、`CF-Connecting-IP` | `context.request.eo.geo.countryName`、`EO-Client-IP` / `X-Forwarded-For` |
| 无环境变量逻辑 | 不内置环境变量 key，见上文说明 |
| 透传上游响应头 | 只透传必要响应头，避免 `Content-Encoding` 等导致的编码问题 |

## 安全提示

- 图片路径 `/t/p/*` 与原版一致**不校验 key**（`image.tmdb.org` 本身公开），防止 key 被白嫖只保护 `/3/*` API
- 请求 `User-Agent` 含 `curl`/`wget`/`python` 等且不含 `Mozilla`，或含 `bot`（`googlebot` 除外）会返回 404 伪装页
- 请定期在 TMDB 后台重置已泄露的 API Key

## 致谢 / License

- 原项目：[kinaxng/CF-TMDB-Proxy](https://github.com/kinaxng/CF-TMDB-Proxy)（Cloudflare Workers 版）
- 上游：[qqcomeup/CF-TMDB-Proxy-](https://github.com/qqcomeup/CF-TMDB-Proxy-)
- License: MIT，见 [LICENSE](LICENSE)
