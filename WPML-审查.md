# KMZ 航线查看器 1.34 · WPML 回放审查

审查范围是 waypoint 执行文件的航线回放、读数和关联的模板参数。读入 KMZ 后，在「航线参数 → WPML 核对」查看全线提示。界面号从 1 开始，文件 index 从 0 开始。核对数量按提示类别合并，含文件缺项、机型限制、模拟假设。未检出异常不能证明任务可执行。

## 机型来源及适配

按 [droneInfo][C] 和 [产品枚举][P] 识别机型。以主文件 missionConfig 中的 droneEnumValue 和 droneSubEnumValue 为准。缺主类型时读同目录模板的完整组合，缺子类型时只接受同主类型模板的补充。冲突采用执行文件。两个文件均无主类型时使用 100 / 1 作为模拟配置，界面显示「默认 M4TD」，CSV 保留原始空值。未知编号不套用 M4TD 的飞行限制。缺子类型时保留已知系列信息，并在核对中提示。

下表列出 1.34 使用的公开规格参考值。升降单位为 m/s，转速单位为 °/s。升降按普通模式或产品表标出的最大垂直速度估算，M300 取 P 模式。水平飞行速度仍取航线。未匹配项沿用模拟输入，未推算挂载相机的实际规格。

| 机型与来源 | 主 / 子类型 | 上升 / 下降 | 机体角速度 | 云台俯仰速度 |
|---|---|---|---|---|
| [M3D、M3TD][S2] | 91 / 0、1 | 6 / 6 | 250 | 100 |
| [M4D、M4TD][S3] | 100 / 0、1 | 6 / 6 | 200 | 100 |
| [M300 RTK](https://enterprise.dji.com/matrice-300/specs) | 60 / 0 | 5 / 4 | 100 | 随负载 |
| [M350 RTK](https://enterprise.dji.com/matrice-350-rtk/specs) | 89 / 0 | 6 / 5 | 100 | 随负载 |
| [M30、M30T](https://enterprise.dji.com/matrice-30/specs) | 67 / 0、1 | 6 / 5 | 100 | 未匹配 |
| [M3E、M3T](https://enterprise.dji.com/mavic-3-enterprise/specs) 与同系列 M3TA | 77 / 0、1、3 | 6 / 6 | 200 | 100 |
| [M4E、M4T](https://enterprise.dji.com/matrice-4-series/specs) | 99 / 0、1 | 10 / 8 | 未匹配 | 100 |
| [M400](https://enterprise.dji.com/matrice-400/specs) | 103 / 0 | 10 / 8 | 100 | 随负载 |
| [M5TD](https://enterprise.dji.com/dock-4/specs) | 130 / 0 | 6 / 6 | 75 | 100 |
| [M5T](https://enterprise.dji.com/matrice-5t/specs) | 139 / 0 | 10 / 8 | 未匹配 | 100 |

- 机模测试按 M3D、M3TD、M4D、M4TD 单独配置。3 系列用 24/162 mm，4 系列用 24/70/168 mm。M3D 和 M4D 的广角视场为 84°，两种 TD 为 82°。可控俯仰均从 −90° 开始，M4TD 上限为 +90°，其余三款为 +35°。若航线目标超出范围会提示并保留指令值。中间焦距、机身动作和镜头运动均为预览估算。
- 软件有两套三维外观。M3D、M4D 复用同系列资产，其他型号缺少外观时单独标注替代机模。未匹配镜头采用 M4TD 视场示意。机型识别不代表支持该机型的全部 WPML 功能。
- 解析与配置位于 parser.js、aircraft.js，速度约束见 dynamics.js。第一视角和机模测试见 cockpit.js、camera.mjs、model-lab.js。原始机型编号与模拟来源分开保留。

## 第 2 点复核

四航点回归样例的 wpmz/waylines.wpml 给出 100-1，按 [DJI 产品枚举][P] 属于 M4TD。第 2 点 index 为 1，到达机头角 −148.4°。按动作组原顺序读取俯仰 −22.9°、单拍、悬停 10 秒、俯仰 0°、机头偏航到 0°。第 3 点目标为 0°。

- 旧版在动作和下一航段衔接时有机会重新套用到达角，产生文件没有写的往返偏航。1.31 从动作最终姿态衔接，两个目标相同时保持方向。此处的衔接属于查看器约定，[公共元素][C] 没有指定冲突时固件的仲裁顺序。
- 文件写了 clockwise。按 [rotateYaw 的适用机型][C]，aircraftPathMode 只列明 M300 RTK、M350 RTK。此文件取目标角，按短弧模拟。以每秒 60 次采样两种模式，机头、机模和镜头各累计转 148.4°，爬升保持 0°。这是软件回归结果。
- 文件在单拍时显式使用 ir,wide。按 [takePhoto 的机型说明][C]，M4D/4TD 列出的存储枚举为 visable 和 ir。软件保留原动作并提示兼容性，不把 wide 改写成 visable。该问题与额外偏航无关。
- 文件未提供可用的规划起飞点。相邻点存在水平同址、高度不同的段。保留垂直飞行并提示检查，无法推断真机会跳过哪个点。已启用绕行，但没有当时的传感器和飞行日志。

## 字段与代码对照

表中「示意」表示 DJI 明确了模式或目标，几何、时间或缺失值处理由查看器选择。应用不向飞机发出指令，不修改文件。

| 核对项 | DJI 原文入口及字段 | 本版行为和边界 | 主要代码 |
|---|---|---|---|
| 执行文件与模板 | [执行文件][W]、[模板][T] templateId、waylineId、index | 按文件与 Folder 分组。执行点的高度、速度、机头、转弯优先。模板名称按索引和坐标匹配，任务缺项用模板补充时提示。名称扩展、自动编号仅用于展示 | parser.js、rules.js |
| 索引与坐标 | [航点][W] index、Point/coordinates | 检查从零连续、唯一及原顺序。经度在前。相邻距离需大于 2 m，分别提示三维估算和仅水平距离不足。文档未说明距离计算细节，保留原点 | parser.js、rules.js、wpml.js |
| 执行高度 | [执行文件][W] executeHeightMode、executeHeight | WGS84 读椭球高，relativeToStartPoint 读相对起飞点原值。realTimeFollowSurface 仅列明 M3E/T/M，地图采样只示意，未模拟实时测距 | parser.js、datum.js、heights.js |
| 起飞位置与高程 | [模板][T] takeOffRefPoint、takeOffRefPointAGLHeight | 纬度、经度、椭球高。优先用椭球高减去当地大地水准面起伏作参考。第二个字段按 DJI 中文说明解作海拔，单独使用时基准未注明，禁止再叠加 DEM。平台复飞 H、另选文件的 H 属于外部推算 | datum.js、heights.js、main.js |
| 起飞 | [进入航线][W] flyToWaylineMode、takeOffSecurityHeight | 从地面出发。M300 单列安全和斜飞分支。M30 先满足安全高度，安全模式先升至所需高度再平飞，斜飞模式可继续斜升，首点较低时平飞后下降。其余机型参考 M30 示例，未模拟已在空中接续。安全高度范围与遥控器、机场场景有关，无法仅凭机型确定使用环境 | datum.js、rules.js |
| 航段速度 | [执行文件][W] waypointSpeed、autoFlightSpeed、globalTransitionalSpeed | 取当前点飞向下一点的速度。过渡段另取过渡速度。范围 1–15 m/s。局部速度无效时以有效巡航速度示意，仍不可用则以 5 m/s 示意并提示 | parser.js、wpml.js、timeline.js |
| 四种转弯 | [航点转弯][C] waypointTurnMode、waypointTurnDampingDist 及 [航段轨迹][W] useStraightLine | 分开处理直线停、曲线停、曲线过点不停、协调转弯。协调转弯和贴合直线的曲线过点需正截距，截距和小于段长。截距异常时不拟合该弯道。有效曲线也只作示意 | wpml.js、turns.js、player.js |
| 机头模式 | [偏航参数][C] waypointHeadingMode、waypointHeadingAngle、waypointHeadingPathMode、waypointPoiPoint | 沿线、手动未知、锁定动作后朝向、均匀过渡、水平朝向兴趣点。区分顺时针、逆时针、短弧和等价 ±180°。手动输入未知 | timeline.js、wpml.js |
| 到点偏航 | [rotateYaw][C] aircraftHeading、aircraftPathMode 及 [机型][P] | 角度相对地理北，范围 ±180°。仅 60/89 使用已列明的动作方向。其他机型短弧示意。航段转向独立于动作转向 | rules.js、timeline.js、dynamics.js |
| 初始动作 | [执行文件][W] startActionGroup | 在首点动作前执行，显示初始动作。与起飞段的相对时机按进入首点后示意。区间回放沿用已有状态，不等于真机断点续飞 | timeline.js、player.js |
| 动作组 | [动作组][C] actionGroupId、actionId、StartIndex、EndIndex、sequence | 核对执行文件集合内的组号及组内动作号，按文件顺序串行。编号异常单列。索引无法唯一定位、顺序或触发缺失时不猜测。跨点 reachPoint 范围暂仅展示 | parser.js、rules.js、timeline.js |
| 触发器 | [动作触发][C] reachPoint、betweenAdjacentPoints、multipleTiming、multipleDistance | 到点动作按索引执行。相邻段均匀调整俯仰。等时和等距结合单拍按正间隔估算，从首个完整间隔开始计数，首次快门相位未经验证 | rules.js、timeline.js |
| 悬停 | [hover][C] hoverTime | 按正秒数独立累计。到点停本身不加等待。过点不停与限时动作冲突时提示并按停留示意 | timeline.js、wpml.js |
| 云台 | [云台动作][C] gimbalRotate、gimbalEvenlyRotate 及 [模板][T] gimbalPitchMode | 绝对模式，仅更新明确启用且角度有效的轴。偏航需 north。仅显式启用时间且时长有效才按指定秒数计时。按点俯仰由 usePointSetting 控制，手动输入未知。未核实的 waypointGimbalHeadingParam 不生成插值 | rules.js、timeline.js、parser.js |
| 拍照与录像 | [相机动作][C] takePhoto、startRecord、stopRecord、payloadPositionIndex、payloadLensIndex、fileSuffix 及 [模板][T] imageFormat | 区分挂载位、镜头存储类型、全局开关、文件后缀。只模拟事件、录像状态和预览响应。单拍与定向拍照的适用枚举分开，不依镜头数量重复计时 | actions.js、rules.js、timeline.js |
| 定向拍照 | [orientedShoot][C] aircraftHeading、gimbalYawRotateAngle、focalLength、accurateFrameValid | M3E/T、M3D/TD、M4D/TD、M4E/T 等核对机头与云台偏航一致性，应用有效姿态与焦距。未模拟框选后的视觉找回 | rules.js、timeline.js |
| 对焦与变焦 | [focus、zoom][C] isPointFocus、isInfiniteFocus、focusX/Y、focusRegionWidth/Height、focalLength | 区分归一化对焦坐标和定向拍摄框的像素字段。焦距按正毫米值。未模拟实际光学、曝光或红外成像 | actions.js、rules.js、timeline.js |
| 失联和绕行 | [任务配置][W] exitOnRCLost、executeRCLostAction、autoRerouteInfo | 继续执行与退出后返航、降落、悬停分开。只读配置，不在正常时间轴制造失联或避障事件 | parser.js、rules.js、view.js |
| 结束动作 | [结束配置][W] finishAction、globalRTHHeight | 末点动作后按无动作、返航、原地降落或回首点退出处理。回首点不重复动作。缺必要位置、高程时停止对应预览。返航高度核对 2–1500 m | finish.js、timeline.js |
| 机场设定高度返航 | [机场 2 手册][D2]、[机场 3 手册][D3] | 3D/4D 系列按机场设定高度场景示意。50 m 内近距移至 H 上方再降落，远距保持较高高度或爬升至设定高度。其他机型不套用近距阈值。未模拟最优返航、降落保护、备降 | finish.js |
| 机型与限速 | [产品支持][P]、[机场 2 规格][S2]、[机场 3 规格][S3] | 按型号使用公开规格作为仿真上限参考，无法据此推断某次飞行的实际工作模式、控制曲线或风场 | dynamics.js、camera.mjs |
| 总时长 | [航线汇总][W] duration、distance | 文件标注单列。播放器和顶部共用一条估算时间轴，选段只计所选范围，逆序为时间轴倒放。起飞、返航和模拟响应另列 | timeline.js、view.js、player.js |

## 没有采用 DJI 飞控规则名义的部分

- S 曲线、加速度、加加速度、三次或二次曲线、机身倾斜、镜头滤波、转向耗时和离点对正均为查看器模型。停点仿真对变焦、独立对焦和拍照分别默认估算 0.5 秒，拍照含相机自身的对焦和曝光。以上时长由用户指定，不代表设备实测值。关闭 S 曲线时仍保留拍照用时和必要的几何估算。
- 未支持的全景、目录、探照灯、喊话等指令仅列出。缺少公开定义的扩展字段不用于推断飞控动作。机模实验室、自动演示、导航镜头、地图坐标适配、EGM96 插值、DEM 和楼模比较属于本地功能。
- 当前核对覆盖回放所用字段，未覆盖全部模板、全部负载组合、固件版本及每个参数的完整必填关系。不能用于生成飞行许可、核准航线净空或代替设备导入、飞行日志验证。

## 回归方法

在项目目录运行 `node wpml-tests.cjs` 检查时间轴和规则。运行 `.\build.ps1` 后执行 `node tests.cjs` 检查导入、图层、核对入口、全屏、机模、选段、动作和 CSV。实际文件仅在本地读取，不打包进程序。

| 本地样本 | 核对结果 |
|---|---|
| 4 点 M4TD | 到点动作、爬升、两种回放模式、顶部与进度条一致 |
| 10 点 M4TD | 10 处到点停，含定向拍照，检查动作和航段速度衔接 |
| 192 点 M4TD | 103 处到点停，89 处过点不停的截距为 0，均提示且不拟合。桌面版检查 98 至 100 点的悬停、拍照、离点和全屏恢复 |
| 208 点 M3TD | 208 处到点停，标出未明确启用的云台转动时长、挂载位和镜头参数问题 |

[W]: https://developer.dji.com/doc/cloud-api-tutorial/cn/api-reference/dji-wpml/waylines-wpml.html
[C]: https://developer.dji.com/doc/cloud-api-tutorial/cn/api-reference/dji-wpml/common-element.html
[T]: https://developer.dji.com/doc/cloud-api-tutorial/cn/api-reference/dji-wpml/template-kml.html
[P]: https://developer.dji.com/doc/cloud-api-tutorial/cn/overview/product-support.html
[D2]: https://dl.djicdn.com/downloads/DJI_Dock_2/User_Manual/20260312/DJI_Dock_2_user_manual_en.pdf#page=81
[D3]: https://dl.djicdn.com/downloads/DJI_Dock_3/20260312/DJI_Dock_3_user_manual_zh-cn.pdf#page=54
[S2]: https://enterprise.dji.com/dock-2/specs
[S3]: https://enterprise.dji.com/dock-3/specs
