# Backstop — 5-minute pitch script

Recorded against the live demo: <https://backstop-bfke.onrender.com>

**About 630 spoken words** — a little over 4½ minutes at a calm pace, which leaves
room for clicks and for the page to settle. Lines under **Say** are spoken; lines under
**Screen** are what the viewer should be looking at.

---

## Before you hit record

1. **Wake the demo two minutes early.** It runs on Render's free tier and takes up to
   50 seconds to wake after a quiet spell. Load it once, let the first batch finish,
   then reload.
2. **Leave the controls at their defaults** — 3,000 cases, 14 days, 10% holdout,
   seed 42, model `none`. Every number quoted below is what that batch shows. If you
   change anything, read the numbers off the screen instead of the script.
3. **Pick your replay case in advance.** In *Why not*, search for **`2ac0ce2b`** — a
   ₹39,887 B2B invoice held by **PR-08** that ends *recovered*. Batches are
   reproducible seed for seed, so the default batch always contains it. If it is
   missing, filter to rule PR-08, outcome *recovered*, and pick any case whose reason
   reads "promise kept".
4. **Run a second batch with "carry learning" ticked**, so the *Learning & model*
   screen shows a table carried from a previous batch rather than a blank start.

---

## 0:00 – 0:30 · The reframe

**Screen:** the landing page, top of the hero.

**Say:**
> The obvious build for revenue recovery is an AI that writes better dunning emails.
> But read this track's acceptance criteria: measurable money recovered, compliant
> escalation, stopping rules with an audit trail, and evidence beyond cherry-picked
> successes. Not one of them is about writing quality. All four are about restraint
> and proof. So Backstop is built around one sentence: *the model proposes; a
> deterministic policy engine disposes.*

---

## 0:30 – 1:15 · The pipeline

**Screen:** scroll to *Recovery pipeline*. Hover each stage left to right as you name it.

**Say:**
> Every at-risk payment becomes a case, and every step writes to one append-only
> ledger. Diagnosis runs cheapest-first: the network's own advice code, a decline-code
> table, a model that learns from outcomes — and an LLM only for the seven percent
> nothing structured explains, which must quote its evidence word for word.
>
> Then eight versioned rules: consent, contact hours, retry ceilings, the RBI
> pre-debit notice, an economic floor. They run *before* planning, so a forbidden
> action is never planned. And dispatch is exactly-once — a duplicate contact is a
> compliance incident, not a bug.

---

## 1:15 – 2:15 · Proof, not gross

**Screen:** *Console → Overview*. Point at the lift bars first, then the money line.

**Say:**
> Three thousand cases. Gross recovery is over a crore — and it lies, because a
> quarter of these would have recovered on their own. So ten percent of every batch
> is never touched. Treated recovers 51 percent, the holdout 24. That gap — **26
> points, plus or minus 5.2** — is what the agent did, and it's significant.
>
> The rupee figure carries its own interval, and the console says plainly it spans
> zero: amounts vary too much for three hundred holdout cases to pin down. Most
> dashboards would print the point estimate anyway. We tell you to read the
> percentage.

**Screen:** move down to *Restraint*.

**Say:**
> Restraint is reported next to recovery: 204 retries ruled out because the network
> said don't — 79 of which would have triggered a per-attempt fee — 1.6 contacts per
> recovery, 12 opt-outs. A recovery rate bought with rising contact is a regression,
> and this is where you'd see it.

---

## 2:15 – 3:10 · What it refused to do

**Screen:** *Why not*. Show the list, then click case `2ac0ce2b`.

**Say:**
> Stopping rules and audit trails: every case where the policy engine said no, and
> the rule that said it. Four dispositions, kept separate on purpose — deny, defer,
> suppress, hard stop.
>
> Any case replays straight from the ledger. Here a cash-strapped buyer promised to
> pay on the fifth, and PR-08 held every contact until then — you don't chase someone
> who's said they'll pay. The promise was kept, and only then did it count as money.
> None of this was built for the demo; it's the log the agent writes as it works.

---

## 3:10 – 4:10 · Learning, and whether it's real

**Screen:** *Learning & model*. Point at "Started from" and the arms-learned count.

**Say:**
> The planner isn't told which actions work — a hand-written table would come from
> whoever wrote the simulator, and you couldn't tell skill from foreknowledge. It
> learns, per action and per how often we've already made contact, so it finds out
> itself that the fifth message isn't worth the first, and it's charged for the
> customers it drives away. Carry the table forward and, on our benchmark, opt-outs
> fall from 22 to 7.
>
> But a simulator can flatter anything, so we re-ran it in eight deliberately wrong
> worlds — customers who fix themselves, actions that half work, buyers who break
> promises. The lift is significant in every seed of every one, and CI fails the
> build if that ever changes. And the breakdown tables are corrected for multiple
> comparisons, so a lucky slice reads *by chance*, not as a result.

---

## 4:10 – 4:45 · Built to be audited

**Screen:** scroll to *Developers*. Send `/api/rules`, then `/api/batches`.

**Say:**
> The console is a thin client over a real API — these are live responses from this
> deployment, not a mock. The core pipeline is standard-library Python with no
> infrastructure to run, 189 tests, and every regulatory constant pinned to its
> source by a test that names the rule.

---

## 4:45 – 5:00 · Close

**Screen:** back to the hero line.

**Say:**
> Backstop doesn't try to contact everyone and see what sticks. It recovers what it
> can prove it recovered, refuses what it isn't allowed to do, and shows you both.
> The data here is synthetic and labelled as such everywhere it appears — the code,
> the rules and the measurement are real.

---

## If something goes wrong on camera

- **The batch is still running:** "On a free-tier host a batch takes a minute — this
  is three thousand cases over fourteen simulated days." Keep talking over the
  pipeline section; it fills in when the batch finishes.
- **The numbers differ from the script:** read them off the screen. The claims hold
  across seeds — the lift is significant in every one we've run — and the exact
  figures are not the point.
- **You run over time:** cut the API section (4:10–4:45). It's the least important
  for this track's criteria.
