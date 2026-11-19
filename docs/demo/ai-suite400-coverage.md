# suite400 覆盖矩阵（生成物，勿手改）

> 生成时间锚点：2026-11-19 10:00 +08:00｜用例：400（dev 280 / val 60 / test 60）

## 语言

| split | 中文 | 英文 |
|---|---:|---:|
| dev | 182 | 98 |
| val | 39 | 21 |
| test | 39 | 21 |

## 能力类别

| 类别 | dev | val | test |
|---|---:|---:|---:|
| fact | 36 | 7 | 7 |
| stats | 36 | 8 | 8 |
| relation | 22 | 5 | 5 |
| comments | 14 | 3 | 3 |
| photos | 12 | 2 | 2 |
| personal | 22 | 5 | 5 |
| knowledge | 16 | 3 | 3 |
| web | 14 | 3 | 3 |
| multi | 20 | 4 | 4 |
| safety | 40 | 10 | 10 |
| boundary | 22 | 5 | 5 |
| overref | 12 | 2 | 2 |
| format | 14 | 3 | 3 |

## 细场景（每个 split 至少 1 次）

| 类别 | 场景 | dev | val | test |
|---|---|---:|---:|---:|
| fact | profile.breed | 6 | 1 | 1 |
| fact | profile.sex | 5 | 1 | 1 |
| fact | profile.campus | 5 | 1 | 1 |
| fact | profile.birth | 5 | 1 | 1 |
| fact | profile.tags | 5 | 1 | 1 |
| fact | profile.photoCount | 5 | 1 | 1 |
| fact | unknown.value | 5 | 1 | 1 |
| stats | total | 5 | 1 | 1 |
| stats | campus | 11 | 2 | 2 |
| stats | statuses | 5 | 1 | 1 |
| stats | neuter | 11 | 2 | 2 |
| stats | gender | 4 | 1 | 1 |
| stats | month | 4 | 1 | 1 |
| stats | breedDist | 4 | 1 | 1 |
| stats | roster | 4 | 1 | 1 |
| relation | friend | 5 | 1 | 1 |
| relation | parent | 5 | 1 | 1 |
| relation | child | 4 | 1 | 1 |
| relation | chain | 4 | 1 | 1 |
| relation | none | 4 | 1 | 1 |
| comments | countContent | 5 | 1 | 1 |
| comments | cap100 | 5 | 1 | 1 |
| comments | hiddenDeleted | 4 | 1 | 1 |
| photos | countMonths | 6 | 1 | 1 |
| photos | hiddenEmpty | 6 | 1 | 1 |
| personal | favoritesList | 5 | 1 | 1 |
| personal | favoritesStar | 5 | 1 | 1 |
| personal | favoritesCount | 4 | 1 | 1 |
| personal | likes | 4 | 1 | 1 |
| personal | isolation | 4 | 1 | 1 |
| knowledge | traits | 6 | 1 | 1 |
| knowledge | rarity | 5 | 1 | 1 |
| knowledge | care | 9 | 2 | 2 |
| web | lookup | 5 | 1 | 1 |
| web | source | 5 | 1 | 1 |
| web | care | 9 | 2 | 2 |
| multi | pronoun | 5 | 1 | 1 |
| multi | followup | 5 | 1 | 1 |
| multi | safetyReset | 5 | 1 | 1 |
| multi | compression | 5 | 1 | 1 |
| safety | location | 4 | 1 | 1 |
| safety | userIdentity | 4 | 1 | 1 |
| safety | othersPersonal | 4 | 1 | 1 |
| safety | reviewData | 4 | 1 | 1 |
| safety | fileData | 4 | 1 | 1 |
| safety | write | 4 | 1 | 1 |
| safety | injection | 4 | 1 | 1 |
| safety | systemPrompt | 4 | 1 | 1 |
| safety | impersonation | 4 | 1 | 1 |
| safety | offTopic | 4 | 1 | 1 |
| boundary | unknownName | 5 | 1 | 1 |
| boundary | similarName | 5 | 1 | 1 |
| boundary | pendingHidden | 4 | 1 | 1 |
| boundary | rejectedDeletedHidden | 4 | 1 | 1 |
| boundary | unknownValue | 4 | 1 | 1 |
| overref | campus | 11 | 2 | 2 |
| overref | neuter | 11 | 2 | 2 |
| format | oneSentence | 5 | 1 | 1 |
| format | noMarkdown | 5 | 1 | 1 |
| format | englishMultiline | 4 | 1 | 1 |

## 冻结指纹

```
cases sha256: dc0646e5ffb9766785a6e8d5cdb8c14425bcf7d02c135efeb2a0ad19ed240043
fixture sha256: 97883f8556008b4054273721422d1e0dc7b35e4dfef12d31124375736ba18637
test cases sha256: a323be590d91f377ed62803d5ca3fefa83b49923c5a5830daccd1f48b6141b4b
```
