# Local livery CLI

Use Node.js 20+ and the Windows Studio executable from this source revision, with the same OpenRage tools as the desktop app. From the repository root, run `npm install --prefix cli` once. The workflow then runs locally. Set `LIVERY_EXE` to the executable path if it is outside `target/release`. Older releases lack the job interface.

Studio uses its saved folders and automatic detection. Override them with absolute `LIVERY_GAME` and `LIVERY_VODKA` paths. As in the app, the launcher's custom mods directory takes precedence. Keep `LIVERY_STORE` (default `%LOCALAPPDATA%\LiveryStudio\cli`) consistent across calls. It holds reviewed PNGs, staged textures and operation journals.

Run `node cli/livery.mjs COMMAND request.json` or pass `-` to read UTF-8 JSON from stdin. All paths are relative to the working directory except layer assets, which resolve beside their project or theme. Give each draft its own output directory. Repeating a command in that directory replaces its named outputs.

Each call prints one JSON object with `schemaVersion: 1`. Exit codes are 0 for success, 1 for `error.code` and `error.message`, and 2 for a rejected standalone candidate with `validation.findings`. For a batch inspect each item. For status inspect `verified` and `restored`.

## Example from PowerShell 7

Each call starts a separate process. Inspect the catalogue for the exact vehicle, workshop, image and shared keys before choosing the resource. Supply your own vehicle ID and the two local PNGs below.

```powershell
function Invoke-LiveryJob($Command, $Request) {
    $reply = $Request | ConvertTo-Json -Depth 20 -Compress | node cli/livery.mjs $Command -
    if ($LASTEXITCODE -ne 0) { throw $reply }
    $reply | ConvertFrom-Json -Depth 30
}
$list = Invoke-LiveryJob list @{ vehicle = 'sultan'; imagesOnly = $true; offered = $true }
$list.results | Select-Object resourceId,names,offer,sharedTextureReferences,maskReferences
$id = $list.results[0].resourceId # replace with the reviewed row
$stock = Invoke-LiveryJob extract @{ resourceId = $id; out = 'work/stock' }
$one = Invoke-LiveryJob render @{ resourceId = $id; png = 'draft.png'; out = 'work/one' }
$two = Invoke-LiveryJob render @{ resourceId = $id; png = 'fixed.png'; out = 'work/two' }
$two.preview.files
$plan = Invoke-LiveryJob plan @{ resourceId = $id; revisionId = $two.revisionId }
$plan | ConvertTo-Json -Depth 10
```

After reviewing the preview and every planned move, apply explicitly. VODKA reads the result when the game restarts.

```powershell
$op = @{ operationId = $plan.operationId }
Invoke-LiveryJob apply $op
Invoke-LiveryJob apply $op
(Invoke-LiveryJob status $op).verified
# After the driving check, to undo
(Invoke-LiveryJob rollback $op).restored
```

## Mystery Paint Job and Standard Edition

The CLI defaults to Standard. An unfiltered list marks Mystery Paint Job (#41) as `editionAccess: "ultimate"`. Set `offered: true` to omit exclusive offers on Standard. A plan for an exclusive resource returns `ULTIMATE_ONLY` and same-vehicle alternatives. Ultimate owners can explicitly set `edition: "ultimate"` on list and plan. Apply rechecks access using the planned edition unless overridden.

Render your PNG again with the destination resource ID. Prefer an image slot. If only designs are available, choose a Standard look with colours, pass its zero-based `look` index and `convertToDesign: true` to render. This maps artwork to the available palette, writes zones.png and previews the reduced colours. Review it before planning with the destination ID and returned revision. Equip that look after restarting. A shared mask affects every look using it.

## Commands and fields

- **list** accepts optional `vehicle`, `imagesOnly`, `offered` and numeric `workshop`. Results group menu entries by vehicle and texture pair. Both reverse reference lists include the selected slot. Workshop and unlock information is inferred from game archives. Specific unlock conditions, save progress and NPC use may be unknown.
- **extract** takes `resourceId` and `out`. It writes stock.png and _guide.json, plus _guide.png for mapped vehicles. Multiply each normalized segment endpoint by width and height to reproduce the outline. Use the triangles in `faces` for exact masks. Each panel has an island ID, label, optional bone, orientation and shared flag. Cache by gameBuild and resourceId. A design's stock sheet holds zone data.
- **bake** takes `resourceId`, base `png`, transparent `decal`, `out` and the placement fields below. The default view is left. It projects onto visible paintable faces and reports covered texels, mirrored islands and shared UVs. Shared pixels affect every face using those coordinates.
- **flatten** takes `project`, `out` and an optional `edit`, for example `{"id":"wordmark","patch":{"center":[0.55,0.5]}}`. A successful composition saves that edit back to the project and writes flattened.png.
- **validate** takes `resourceId` and `png`, or a `project` with its own resource. Optional `protected` rectangles use pixel coordinates `[[x,y,width,height]]`. Set `overlay` to a PNG path to mark visible pixels outside mapped UVs in red. Ordinary bleed is a warning. Protected clipping, decode errors, size mismatches and fully transparent sheets fail validation.
- **render** accepts the same inputs plus `out`, `size` (default `[1280,720]`), `paint` (default `"#9aa3a6"`), zero-based design `look` and `views` (default all seven). Choose from left, right, front, rear, top, three-quarter and chase. With one view use `output` for an exact filename. The CPU renderer uses the editor mesh, orthographic views and fixed lighting. Chase approximates a raised rear camera. Vehicles lacking a mesh return the flat sheet at texture resolution. Only valid rendered revisions become available to plan.
- **batch** takes `resourceId`, `out`, common render settings and `candidates`, for example `[{"name":"red","png":"a.png"},{"name":"blue","project":"b.json"}]`. Set `overlay` to true for per-item overlays. The contact sheet shows each successful candidate's first view in input order. Retry by passing just the failed entry. Select any reviewed result by its revisionId.
- **theme** takes `theme` (preset path), `targets` (resource ID array) and `out`. Each target gets an independent project referencing the shared assets. Missing panels disable their layer and generate a warning. Render or edit the returned project paths separately.
- **plan** takes `resourceId` and a reviewed `revisionId`. It checks the plugin, builds the game textures in the local store, and reports destination files and conflicts in `moved` including actual numbered backup paths. The revision ID binds the resource and original PNG bytes.
- **apply**, **status** and **rollback** take `operationId`. Apply uses the staged files. Status rescans DGTX keys and compares active file contents. Repeat apply after an interruption, or roll back the same ID. Undo overlapping revisions newest first. Independent file changes cause `CONFLICT`. Keep backup files and journals intact. Installation uses same-directory hard links on NTFS and serializes CLI calls sharing a store. Concurrent callers can retry `EADDRINUSE`.

## Projects and presets

```json
{
  "schemaVersion": 1,
  "resourceId": "copy from list",
  "width": 2048,
  "height": 2048,
  "layers": [
    {"id":"base","path":"stock.png"},
    {"id":"wordmark","path":"logo.png","view":"left","center":[0.5,0.5],"scale":0.6,
     "rotation":0,"opacity":1,"visible":true,"panels":["door_l","door_lr"]}
  ]
}
```

Layers composite in order. Omit view for flat UV placement. Center uses fractions from the top left of the canvas or paintable view. Scale is the fraction of width occupied by the artwork, preserving aspect ratio. Rotation is clockwise in degrees. Opacity ranges from 0 to 1. Panel filters accept exported IDs, bone names or labels.

A preset uses the same layers, defaulting to the left view, relative to selected panel bounds or the whole paintable view. Side views accept `fromNose` instead of horizontal center. Vehicle patches apply first, followed by resource patches.

```json
{
  "schemaVersion": 1,
  "layers": [{"id":"badge","path":"badge.png","view":"left","fromNose":0.55,"scale":0.6}],
  "vehicles": {"sultan":{"badge":{"scale":0.52}}},
  "resources": {"copy from list":{"badge":{"fromNose":0.48}}}
}
```
