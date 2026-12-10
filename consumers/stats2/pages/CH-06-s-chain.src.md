ある店で、いちごのパックの販売数が次のように動いた。

| 週 | 販売数と、前の週からの増減率 |
| --- | --- |
| 1週目 | {{data:week1}}パック |
| 2週目 | {{data:week2}}パック。({{data:week2}}−{{data:week1}})÷{{data:week1}}＝{{def:stats2:ch06-change-1-2|num:2}}で{{def:stats2:ch06-change-1-2|pct:0}}%増 |
| 3週目 | {{data:week3}}パック。({{data:week3}}−{{data:week2}})÷{{data:week2}}＝{{def:stats2:ch06-change-2-3|num:1}}で{{def:stats2:ch06-change-2-3|pctabs:0}}%減 |

1週目から3週目までで、何%増えたか。「25%増えて10%減ったから、25−10＝{{def:stats2:ch06-naive-sum|pct:0}}%増」と考えたくなる。しかし、3週目の{{data:week3}}パックを1週目の{{data:week1}}パックと比べると、({{data:week3}}−{{data:week1}})÷{{data:week1}}＝{{def:stats2:ch06-change-1-3|num:3}}で、{{def:stats2:ch06-change-1-3|pct:1}}%増である。{{def:stats2:ch06-naive-sum|pct:0}}%とは{{def:stats2:ch06-naive-gap|pct:1}}ポイント違う。

**2つの率は、基準が違う。** 25%は1週目の80パックに対する率、10%は2週目の100パックに対する率である。10%減は100パックの10%、つまり10パック減ったことで、80パックの10%（8パック）が減ったことではない。
