# VibCut 口播剪辑评估样例

每个 `.json` 文件描述一条已人工复核的口播素材及本次算法输出。

- `durationMs`：原素材总时长，单位毫秒。
- `annotations`：不重叠的人工标注时间段；`keep` 是有效内容，`remove` 是确认可删内容，且每个样例必须至少包含一段 `keep`。
- `suggestions`：Agent 生成的剪辑建议；只有 `selected: true` 的建议计入实际删除结果。
- `riskLevel` / `expectedRiskLevel`：Agent 风险分类与人工期望分类。评估时把 `low` 视为二分类目标。
- `captionChecks`：字幕实际时间与人工期望时间；首尾边界误差都不超过 `captionSyncToleranceMs` 时视为同步正确。

误删率 = 被选中建议覆盖的 `keep` 时长 / 全部 `keep` 时长。重叠建议先合并，避免重复计数。脚本同时输出低风险二分类准确率、字幕同步正确率和最大字幕边界误差。误删率不超过 5%、低风险分类与字幕同步均为 100%，且没有被选中的高风险建议时，样例通过。

运行全部样例：

```bash
pnpm eval:suggestions
```
