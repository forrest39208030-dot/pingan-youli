# 平安有礼

[打开在线演示](https://forrest39208030-dot.github.io/pingan-youli/) · [备用演示](https://pingan-youli.wevisxa-ds.chatgpt.site) · [本地版使用说明](./PingAn-Mac-Flask/使用说明.md)

平安有礼是一款面向老人和子女的家庭关怀课程项目。老人拍照报平安，子女可以查看签到记录，在老人未按时签到时看到提醒。连续签到达到 7、14 或 30 天后，还可以体验礼物申请、寄送和收货。

## 在线演示

首次打开时，示例家庭已有 6 天签到记录。在老人端点击“报平安”，用样例拍照并提交，就能看到子女端的状态变化，并解锁第 7 天的鸡蛋礼盒。“场景设置”可用于体验未签到、不同奖励阶段和恢复默认演示。

网页版的两个角色在同一浏览器里共享演示数据，不同设备或浏览器之间不会同步。签到照片保存在当前浏览器，恢复默认演示会清除已有记录。请使用示例资料。电话、短信和寄送流程仅供演示，不会实际拨号、发短信或下单。

“人脸健康自测”可用静态样例练习取景。选择开启相机后，程序在浏览器内处理短视频，尝试估算脉率。自测不比对身份，不保存视频或读数，不能用来判断健康状况。

## 源码目录

| 位置 | 内容 |
| --- | --- |
| [docs](./docs/) | 公开演示版。网页入口为 index.html，主要逻辑在 static 中。 |
| [PingAn-Mac-Flask](./PingAn-Mac-Flask/) | 本地版。app.py 处理签到、提醒和礼物等业务，run.py 负责启动服务，数据保存在本机 SQLite 数据库。 |
| [人脸视频自测](./docs/static/health/) | check.js 负责取景和提示，face.mjs 定位人脸，pulse.mjs 估算脉率。 |
| [tests-web](./tests-web/) | 网页演示版的流程测试。 |

## 本地运行

使用带 SQLite 的 Python 3.9 或更高版本。项目已附带本地运行所需的 Python 依赖。解压后从项目根目录运行以下命令。

```sh
cd PingAn-Mac-Flask
python3 -B -I -S run.py
```

在浏览器打开 [本机页面](http://localhost:5731/)。macOS 也可以双击“启动平安有礼.command”。本地版默认从家庭绑定开始，可在场景设置中直接体验第 7 天签到。本地服务只监听本机地址，关闭时按 Ctrl+C。

GitHub Pages 使用 main 分支的 /docs 目录。两个演示链接分别保存各自的体验记录。

## 运行测试

从项目根目录执行。第二条命令需要 Node.js 20 或更高版本。

```sh
python3 -B -I -S PingAn-Mac-Flask/run.py --test
node --test tests-web/demo.test.mjs PingAn-Mac-Flask/tests/pulse.test.mjs
```

## 第三方资源

[图标许可](./docs/static/TABLER-LICENSE.txt) · [人脸检测模型许可](./docs/static/health/LICENSE.txt) · [Python 依赖及许可](./PingAn-Mac-Flask/vendor/)
