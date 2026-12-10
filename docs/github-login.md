# GitHub 登录与客户端下载

1. 在 GitHub Settings → Developer settings → OAuth Apps 注册应用。Homepage URL 填部署域名，Redirect URI 填 `https://你的域名/api/auth/github/callback`，不启用通配匹配或 Device Flow。
2. 使用管理员账户打开 `/admin.html`，进入「登录设置」，填 Client ID、Client secret 并勾选启用，保存配置。后续修改时 Client secret 留空会保留已有密钥。
3. 网页和 Windows 客户端重新进入账户页即可使用 GitHub 登录；桌面端在系统浏览器授权后自动完成登录。

新 GitHub 账户无需邮箱。已有邮箱账户应先登录，再在「账户与同步」绑定 GitHub，两个登录入口使用同一个账户和饮水记录，不按邮箱自动合并。管理员账户也应通过绑定接入，避免创建另一个普通账户。

GitHub 登录或绑定成功后，没有头像的账户会自动导入 GitHub 头像。已有账户下次使用 GitHub 登录也会补齐；已有头像不会被覆盖，后续可自行上传替换。服务端仅下载官方头像域名的 JPG/PNG 图片，限制超时及体积，重新编码为 128×128 JPEG 存入 MySQL，账户页、排行榜和管理后台共用。头像下载失败不会阻止登录，下次 GitHub 登录会重试；无需增加 OAuth 权限或修改配置。

Client secret 仅发送至自己的 HTTPS 后端，使用由 `EMAIL_CODE_KEY` 派生的密钥加密后保存到 MySQL，接口不回显。备份应同时保留数据库和该环境密钥；更换 `EMAIL_CODE_KEY` 后需重新配置 GitHub 登录。数据库升级自动允许 GitHub 账户的邮箱为空，原有邮箱账户不变。GitHub 仅请求 `read:user`，使用固定用户 ID 绑定身份，授权码使用 PKCE，临时登录流程十分钟失效。

网页「软件下载」提供官方 Windows 安装包，桌面「软件更新」显示当前版本与最新版本，下载完成并验证发布签名后由用户确认安装。下载服务固定读取 `kkkcreate/water-reminder` 的最新正式 Release，缓存五分钟。安装包名须为 `qingyin-X.Y.Z-windows-x64.msi`；提供同名 `.sig` 文件时才向桌面推送更新。部署新版前请先发布对应桌面安装包。

排行榜允许游客查看日、周、月、年排名、昵称、头像和汇总量；个人记录、同步与管理接口仍需登录。
