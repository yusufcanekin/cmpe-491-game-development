"""Summarize saved, completed episode results without making API calls."""
import json, math, statistics, sys
from pathlib import Path
folder=Path(sys.argv[1])
runs=[json.loads(line) for line in (folder/'runs.jsonl').read_text().splitlines() if line]
config=json.loads((folder/'config.json').read_text())
fmt=lambda value:f'{value:.1f}'
lines=['# Jev / random / greedy benchmark','',f"Model requested: `{config['requested_model']}`. Observation: `{config['mode']}`. Prompt: `{config['prompt_version']}`.",'','Fixed initial board per level; 20 shared refill seeds (1001–1020). No lookahead or future refill information. No silent fallback. Greedy computes immediate match counts itself from the raw board. These are exploratory agent-based completion rates, not human difficulty.','','| Level | Agent | Wins / valid episodes | Completion rate | Wilson 95% interval | Moves on wins | Remaining blue on losses | API failures |','|---|---|---|---|---|---|---|---|']
for level in range(1,4):
 for agent in ['random','greedy','jev']:
  group=[r for r in runs if r['level']==level and r['agent']==agent]
  valid=[r for r in group if r['status']!='infrastructure_failure'];n=len(valid)
  wins=[r for r in valid if r['status']=='won'];losses=[r for r in valid if r['status']!='won']
  p=len(wins)/n if n else 0;z=1.96
  center=(p+z*z/(2*n))/(1+z*z/n) if n else 0
  margin=z*math.sqrt(p*(1-p)/n+z*z/(4*n*n))/(1+z*z/n) if n else 0
  moves=fmt(statistics.mean(r['moves_used'] for r in wins)) if wins else '—'
  remaining=fmt(statistics.mean(r['remaining'] for r in losses)) if losses else '—'
  lines.append(f'| {level} | {agent} | {len(wins)}/{n} | {p:.0%} | {max(0,center-margin):.0%}–{min(1,center+margin):.0%} | {moves} | {remaining} | {len(group)-n} |')
jev=[r for r in runs if r['agent']=='jev']
decisions=[d for r in jev for d in r['decisions'] if d.get('provider')=='jev']
latencies=sorted(d['latency_ms'] for d in decisions)
versions=sorted({d.get('resolved_model','unknown') for d in decisions})
lines+=['','## Usage and runtime','',f'- Completed live decisions: {len(decisions)}; attempted: {config["live_calls_attempted"]}.',f'- Resolved models: {", ".join(versions)}.',f'- Input tokens: {sum(r["input_tokens"] for r in jev):,}; output tokens: {sum(r["output_tokens"] for r in jev):,}.',f'- Total Jev episode wall time: {sum(r["elapsed_ms"] for r in jev)/1000:.1f} seconds.']
if latencies:
 lines+=[f'- Decision latency: mean {statistics.mean(latencies):.0f} ms, median {statistics.median(latencies):.0f} ms, p95 {latencies[math.ceil(.95*len(latencies))-1]} ms.']
lines+=['- Currency cost is not inferred from usage; consult provider billing.','- Raw traces include action probabilities, confidence, requested/resolved model IDs, latency, token usage, resulting boards and cascade events. Confidence is not a level win probability.','','## Paired results against greedy','','| Level | Both win | Jev only wins | Greedy only wins | Both lose |','|---|---|---|---|---|']
for level in range(1,4):
 a={r['seed']:r for r in runs if r['agent']=='jev' and r['level']==level and r['status']!='infrastructure_failure'}
 b={r['seed']:r for r in runs if r['agent']=='greedy' and r['level']==level and r['status']!='infrastructure_failure'}
 counts=[0,0,0,0]
 for seed in a.keys()&b.keys():
  aw=a[seed]['status']=='won';bw=b[seed]['status']=='won'
  counts[0 if aw and bw else 1 if aw else 2 if bw else 3]+=1
 lines.append('| '+str(level)+' | '+' | '.join(map(str,counts))+' |')
lines+=['','Shared seeds do not synchronize boards after different actions. The three levels are development fixtures, not a held-out corpus. Twenty trials per level gives wide uncertainty intervals. These observations do not establish superiority across match-3 games or predict human completion rates. An immediate-effects Jev condition has not been run in this benchmark.','']
(folder/'REPORT.md').write_text('\n'.join(lines))
print('\n'.join(lines))
