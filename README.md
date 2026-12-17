# 现场小游戏 · 扫码互动暖场 | Yuanbao Live

适合**日常活动暖场、社区活动、年会、团建和聚会破冰**的多人网页小游戏。主持人用电脑投屏，大家用手机扫码，在同一个房间倒计时开玩，结束后大屏自动出榜。

**扫码即玩，免登录、免注册、免下载。** 参与游戏只需房间号和临时昵称，不要求真实姓名、手机号或微信授权，不读取定位、相册或通讯录。没有账号体系，也不需要数据库。

Self-hosted QR code party games for icebreakers and live events. Join from a phone, play together and see the live leaderboard on a big screen. No sign-in, app install or personal profile required.

## 五款游戏

| 接元宝 | 点钞大赛 | 福鼠出洞 | 切福果 | 福牌配对 |
| :---: | :---: | :---: | :---: | :---: |
| <img src="public/assets/previews/catch.webp" alt="拖动篮子接元宝" width="145"> | <img src="public/assets/previews/cash.webp" alt="滑动点钞" width="145"> | <img src="public/assets/previews/mole.webp" alt="轻点福鼠" width="145"> | <img src="public/assets/previews/slice.webp" alt="划过福果" width="145"> | <img src="public/assets/previews/match.webp" alt="翻牌配对" width="145"> |
| 左右拖动篮子 | 轻点或滑动 | 点冒头的福鼠 | 轻点或划过 | 翻出相同的字 |

## 现场怎么玩

1. **主持人投屏。** 打开 `/host` 自动建房。左侧是二维码和四位房间号，右侧选择游戏、标准或轻松模式，可以边放玩法演示边扫码。
2. **手机扫码。** 房间号自动填好，点击「随机昵称」或自己取名。不小心关掉页面，重扫同一个二维码就能回到原位。等待时能试玩 10 秒，正式开局自动切换，试玩分数不上榜。想先体验，可从首页点「先试玩」，不必进房。
3. **一起开玩。** 确认在线人数，选择 20、30 或 45 秒。大屏实时展示前十名，结束后公布完整排名。同分并列，奖品有限时请提前说明处理办法。
4. **换玩法继续。** 「再来一轮」保留参与者；「重新创建房间」会通知旧房间的参与者重新扫码。

第一次带长辈玩，建议先用轻松模式演示一轮。接元宝的篮子更宽，福鼠停留更久，福牌配对会先亮牌 2 秒。

## 快速运行

使用 Node.js 20 或更高版本，安装依赖后即可启动，不需要前端构建。

```sh
git clone https://github.com/callmepopo/yuanbao-live.git
cd yuanbao-live
npm ci
npm test
npm start
```

在电脑打开 `http://127.0.0.1:3210`。首页为 `/`，主持大屏为 `/host`，参与入口为 `/play`，独立试玩为 `/play?practice=1`，健康检查为 `/api/health`。

**手机无法使用电脑的回环地址。** 在同一 Wi-Fi 下临时调试时，将下面的示例 IP 换成电脑的局域网 IP，重启后再扫码：

```sh
HOST=0.0.0.0 PORT=3210 PUBLIC_URL=http://192.168.1.20:3210 npm start
```

## 正式活动部署

设置 `PUBLIC_URL` 为手机能访问的 HTTPS 根地址。房间只保存在单个 Node 进程内，活动期间不要重启或在多个进程之间轮询。

- **已有 HTTPS 反向代理：** 让 Node 监听 `127.0.0.1:3210`，设置 `PUBLIC_URL=https://game.example.com`。转发普通请求和 `/ws`，保留 WebSocket 升级头。可参考 [Nginx 示例](deploy/nginx-yuanbao.conf) 和 [systemd 示例](deploy/yuanbao-live.service)，替换域名、证书和目录。
- **Node 直接加载证书：** 同时设置 `TLS_CERT` 和 `TLS_KEY`，使用自己的 PEM 文件。下面以 8443 端口为例：

```sh
HOST=0.0.0.0 PORT=8443 PUBLIC_URL=https://game.example.com:8443 \
TLS_CERT=/etc/ssl/game/fullchain.pem TLS_KEY=/etc/ssl/game/privkey.pem npm start
```

使用 [Dockerfile](Dockerfile) 时，容器内设置 `HOST=0.0.0.0`，将可写数据目录挂载到 `/app/data`，确保容器内的 `node` 用户可写。不要将证书、环境变量文件或数据目录提交到仓库。

## 隐私与数据

- **游戏参与：** 房间内显示临时昵称和分数，请使用化名。服务器不保存个人成绩文件。换房、房间闲置 6 小时或服务重启后，内存房间清除；没人加入的空房间在主持页面关闭约 30 分钟后释放。参与者手机会记住一串随机编号和上次昵称 6 小时，用于关掉页面后回到原位。
- **历史排名：** 仅主持人浏览器本地保留最近 20 轮，可从「历史记录」清空。使用公共电脑时，活动结束请清空。
- **匿名统计：** 记录建房及开局时间、房间号、轮次、玩法、参赛人数和时长，不计入试玩、昵称或个人分数。默认写入 `data/analytics.jsonl`，可通过 `ANALYTICS_FILE` 指定路径，用 `npm run stats` 查看汇总。
- **自愿反馈：** 「提建议」独立于游戏，可不填写联系方式。建议和选填联系方式会保存在服务器，默认路径为 `data/feedback.jsonl`，可通过 `FEEDBACK_FILE` 修改。建议不公开展示，页面提交后只提示成功；正文中的常见号码和邮箱保存前会遮盖。仅授权维护者应可读取数据文件。

## 验证与范围

`npm run test:50` 会在本机临时启动独立服务，模拟 50 个参与端同时入房，跑两轮 20 秒对局，逐一比对分数、名次和提交确认，随后换房并清理测试数据。它不访问线上服务，也不代替真实手机和会场网络彩排。

项目用于现场互动，不含支付、领奖登记或专业防作弊功能。正式发奖请由工作人员核对轮次、昵称和名次。详细规则见 [需求与验收](需求与验收.md)。
