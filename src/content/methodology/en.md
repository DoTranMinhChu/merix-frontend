---
title: How MERIX forecasts
description: What the chance of going up says, over how long, from which model, and how far to trust it.
heading: What the chance of going up says, and how far to trust it
lede: Before using a number, know which question it answers.
---

## Two outcomes, five horizons

For the question "does the price go up", MERIX computes the chance of **up** and of **not up** over 1,
5, 21, 63 or 252 trading sessions. "Not up" includes a flat price. Trading sessions are not calendar days: 21 sessions
is usually about one month.

## Three numbers, three different questions

A symbol can carry up to three numbers. Do not read them as if they were the same.

- **Price:** "Does the price go up?". This is the main number, and the only one called the chance of
  going up. A stock down 2% is "not up", even if its sector fell 5%.
- **Against the market:** "Is it stronger than the market?". A stock down 2% while the market fell 5%
  is still stronger. This number **does not say whether the price rose or fell**.
- **Against the sector:** "Is it stronger than its sector?". The same again, measured only against
  that symbol's sector.

The two comparisons are extra information: they have their own column and their own name, and are never
called the chance of going up. For market and sector indices the data to compare with may be missing
or on different dates; MERIX then gives no number and records the reason.

## Prices and input data

The chart draws adjusted closing prices from collected data, not live quotes. Each symbol states its
latest session; prices and forecasts can be updated at different times.

Data is used only from the moment it became available: information not yet published when a forecast
is made is never used as though it were known. When several sources carry the same session, MERIX
takes the higher-priority source, breaking ties on the source code. Which source was loaded first is
**not** considered: that reflects the job schedule, not which source is more trustworthy. The chart
and the model follow the same rule, so the number you see is exactly the number the model used.

## The model in use

The number you see comes from the **equal_ensemble** model: it combines several component models at
equal weight. MERIX also has the history, ewma_history, conditional_momentum, conditional_regime,
logistic and shrink50 models.

**The model in use has proven nothing.** Over the 2018–2020 validation period, across 100 heavily
traded symbols and 523,985 scored forecasts, **not one** of the seven models was shown to guess better
than the historical rate of going up. The measure is Brier skill, corrected for the number of
configurations tried, and no model has a confidence interval that excludes zero. equal_ensemble is kept
because **no model is better**, not because it has been shown to be good. Read every number with that
in mind.

## Validation levels

MERIX puts its own model at one of five levels. Only at "Exploratory validation" and "Validated" can a
number stop being experimental.

- **Not validated:** not enough evaluation yet to say the model can guess.
- **No better than the past rate of rises:** not shown to guess better than that rate.
- **Exploratory validation:** evaluated only on past data that was itself used to build the model.
- **Validated:** forecasts were issued before the outcome was known, then scored; error remains.
- **Drifting away from what happens:** the stated chance and the real outcome agree less well than before.

## Three cases when reading a number

- **No forecast yet:** MERIX declines and says why. There is no number, only “–” in the cell.
- **Not enough basis:** there is a number, but not enough basis to trust it over a 50/50 guess. On the
  pages these numbers are called **"Experimental"**. Each one looks like any other number and is not
  dimmed; the page says once, close to the table, that the figures are experimental.
- **No different from a 50/50 guess:** the model is validated, but the number sits close to 50%, no
  different from a coin flip. How wide "close to 50%" is was not set by hand: it comes from the
  confidence interval measured for the very model in use, and the less certain the measurement, the
  wider the band. When nothing has been measured there is **no band**, and the number is experimental
  instead of being called different from 50/50.

## When there is no forecast

A horizon can lack a forecast because of too little price history, too few independent observations,
thin coverage, missing data to compare with, or corporate actions that are not up to date. The cause
is stated right under the forecast table on the symbol's page; only the 252 session horizon is left out
while it has no number. An empty cell is never replaced by 0% or 50%.

## Your watchlist

The star saves up to 100 symbols. While you are signed out, the list lives only in the browser of this
device: it does not reach other devices and may be lost when browser data is cleared. It is for your
own tracking, not a portfolio or a recommendation.

## Reading it right

A 60% chance of going up does not mean the price will certainly rise, nor that it will rise by 60%.
Read it together with the horizon, the data date, and whether it is still experimental.
