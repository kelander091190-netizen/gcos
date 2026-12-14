# UP → DOWN → UP 生命周期状态图

```text
                  attempt_begin_v2
                  generation = current.generation + 1
                          |
                          v
                  +----------------+
                  |   ATTEMPTING   |
                  +----------------+
                    |          |          |
        finish SUCCEEDED   finish FAILED   finish UNKNOWN
                    |          |          |
                    v          v          v
              +----------+ +--------+ +----------+
              | SUCCEEDED| | FAILED | | UNKNOWN  |
              +----------+ +--------+ +----------+
                    |          |          |
              mark_applied   no APPLIED   GLOBAL BLOCK
                    |          |          |
                    v          v          v
        current(direction, generation+1)  attempt_resolve_v2
        applied_v2 history row            requires evidence + SHA
                                          |
                                          v
                                  SUCCEEDED or FAILED
```

## 方向转换

```text
NO_STATE --UP gen=1--> UP gen=1
UP gen=1 --DOWN gen=2--> DOWN gen=2
DOWN gen=2 --UP gen=3--> UP gen=3
UP gen=3 --DOWN gen=4--> DOWN gen=4
```

## 阻断规则

```text
same direction replay:        BLOCKED
DOWN without current UP:      BLOCKED
stale generation:             BLOCKED
any global UNKNOWN:           BLOCKED
attempt_finish on UNKNOWN:    BLOCKED
resolve without evidence SHA: BLOCKED
```

## 离线验证结果

`SIMULATED_ROUNDTRIP.json`：

```text
first_up_count=24
down_count=24
second_up_count=24
down_is_exact_reverse=true
history_count=72
attempt_count=72
result=PASS
```

该结果仅为离线状态机证明，不代表阶段 B 真实数据库 roundtrip。
