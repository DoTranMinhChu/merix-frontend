---
title: Methodology
description: Understand the probabilities, horizons, models and validation limits behind MERIX.
eyebrow: MERIX / RESEARCH NOTES
heading: Understand the probability. Understand its limits.
lede: A useful result starts with knowing what it is actually saying.
backLink: ← Back to the analysis workspace
---

## Two outcomes, five horizons

For the absolute price target, MERIX computes the probability of going up and of not going up
over 1, 5, 21, 63 or 252 trading sessions. "Not up" includes a flat price. Trading sessions are
not calendar days: 21 sessions is usually about one trading month.

## Three targets: which question the number answers

An asset can carry up to three numbers, and they answer **three different questions**. Do not
read them as if they were the same.

- **Absolute price** — "Does the price go up?". This is the default target and the one called
  "probability of going up". A stock down 2% is "not up", even if its sector fell 5%.
- **Against the market** — "Does it beat the market?". A stock down 2% while the market fell 5%
  still counts as beating it. This number **says nothing about whether the price rose or fell**.
- **Against the sector** — "Does it beat its sector?". Same again: measured only against that
  symbol's sector, and silent about the direction of the price.

The two comparative targets are supplementary. They live in their own block with their own badge
and are never labelled "probability of going up". For market and sector indices the benchmark
series may be missing or on a different time axis; the system then declines and records the
reason.

## Prices and input data

The chart shows adjusted closing prices from collected data. This is not a real-time quote
board. Each asset states its most recent data session; prices and forecasts can carry different
update times.

Data is treated by when it became available: information not yet published at the decision
moment is never used as though it were known. When several sources carry the same session, the
system takes the higher-priority source, breaking ties on the source code. Ingestion time is
**not** used to break ties: it reflects the job schedule, not which source is more trustworthy.
Chart and model share this rule, so the number you see is exactly the number the model used.

## The default displayed model

The dashboard uses the **equal_ensemble** family, which combines its component models at equal
weight. The system also carries the history, ewma_history, conditional_momentum,
conditional_regime, logistic and shrink50 families. Every on-screen result carries its model
version and validation status.

**The displayed model family has proven nothing.** Over the 2018–2020 validation period, across
100 highly liquid symbols and 523,985 scored forecasts, **not one** of the seven families had a
Brier skill confidence interval — after correcting for the number of configurations tried — that
excluded zero. equal_ensemble remains the default because **no family is better**, not because
it has been shown to be good. Every number on screen should be read with that in mind.

## Validation states

- **Not validated:** there is not yet enough evaluation to say the model has skill.
- **No better than baseline:** not yet better than using the historical rate of going up.
- **Exploratory validation:** evaluated on historical data that was itself used during
  development.
- **Validated:** prospectively evaluated, with forecasts issued before the outcome was known;
  error remains.
- **Calibration has drifted:** the agreement between stated probability and observed outcome has
  degraded.

## Three states when reading a number

- **No forecast issued:** the system declined, and says why. There is no number.
- **No basis yet:** there is a number, but the model is not validated enough to trust it. The
  number is dimmed and no gauge is drawn.
- **No signal:** the model is validated but the number sits close to 50%, inside the band where
  it is indistinguishable from a coin flip. The width of that band is **no longer a hand-typed
  constant**: it is derived from the width of the measured skill confidence interval for the
  model on display — the less certain the measurement, the wider the band. When skill has not
  been measured at all there is **no band**, and the number moves to the "no basis yet" state
  rather than being declared a signal.

## When the system issues no forecast

Too little price history, too few independent observations, thin coverage, a missing benchmark
series or corporate actions that have not been synced can each leave a horizon without a
forecast. Each case records its cause. An empty cell is never replaced by 0% or 50%.

## Your watchlist

The star saves up to 100 symbols in this browser on this device. The list does not sync to other
devices and may be lost when browser data is cleared. It is a way to organise personal research,
not a portfolio or an investment recommendation.

## Reading results responsibly

A probability of 60% does not mean the market will certainly rise, nor that the price will rise
by 60%. Read it together with the horizon, the data date, the model version and the validation
status.
