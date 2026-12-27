# 园区参考数据

本目录用于演示和测试本地地形与楼模导入。数据未经现场测量，不能作为飞行净空判断依据。

- `园区建筑.geojson` 取自 Zhu, X. X., Chen, S., Zhang, F., Shi, Y., and Wang, Y. (2025), [GlobalBuildingAtlas](https://doi.org/10.5194/essd-17-6647-2025)，经 [Taylor Geospatial 的 GeoParquet 发布](https://source.coop/tge-labs/globalbuildingatlas-lod1)，裁取园区附近约 2 公里见方的范围并保留 214 个有效的 TUM 预测建筑面（ours2），转换为 WGS84 GeoJSON。许可为 [CC BY-NC 4.0](https://creativecommons.org/licenses/by-nc/4.0/)，仅限非商业用途，详见[原作者说明](https://github.com/zhu-xlab/GlobalBuildingAtlas)。高度为模型估值。
- `园区地形.tif` 由 Mapzen Terrain Tiles 的 [N32E118 高程瓦片](https://s3.amazonaws.com/elevation-tiles-prod/skadi/N32/N32E118.hgt.gz) 裁切为 221 × 221 的 GeoTIFF，格网间隔 1 角秒，参见 [Mapzen 数据归属](https://github.com/tilezen/joerd/blob/master/docs/attribution.md)。
- 两个文件都独立存放在 EXE 外。在线模式无需这个目录。全国楼模仅按视野范围请求，区域统计会随着窗口大小、缩放和地图中心变化。
