---
title: How MERIX forecasts
description: What the chance of going up says, from which price, over how long, and how far to trust it.
heading: What the chance of going up says, and how far to trust it
lede: Before using a number, know which question it answers.
---

## Three outcomes, three horizons

MERIX computes the chance that a price will **rise**, stay **flat** or **fall** over 1, 5 and 21 trading
sessions. The three add up to 100%, so a price that does not rise need not fall. Trading sessions are not
calendar days: 5 sessions is usually a week, and 21 sessions about one month.

Flat means a closing price that has practically not changed: less than half a price step. The VN-Index has no
flat outcome.

MERIX only forecasts single stocks and the VN-Index.

## Measured from which price

- **From the open of the session to the close.** This is the main number, used on every page. It starts at
  the open of the session right after the forecast is issued, the earliest price you can still buy at once
  you have read it.
- **Against the close of the session before.** An extra line on the page of the symbol, for 1 session only. It
  includes the overnight gap: whatever the price has already jumped at the open can no longer be bought.

Forecasts are issued between 08:40 and 09:00 before each session, from what is known by then, and are not
changed after the open. If data is missing at that time, there is no forecast that day. When the market has
opened and there is no forecast for today, the page says so and dates the older numbers.

## Prices and input data

The chart draws adjusted closing prices from collected data, not live quotes. Each symbol states its
latest session; prices and forecasts can be updated at different times.

Data is used only from the moment it became available: information not yet published when a forecast
is made is never used as though it were known. When several sources carry the same session, MERIX
takes the higher-priority source, breaking ties on the source code. Which source was loaded first is
**not** considered: that reflects the job schedule, not which source is more trustworthy.

The model works out price changes itself, from unadjusted prices and corporate actions, while the chart draws
prices the source has already adjusted, so the two can differ slightly.

## Where the number comes from

**By default, the number you see is the base rate.** The base rate is the average rate of rises of all stocks
in the past, adjusted for how often the price of that stock stays flat. The
VN-Index uses its own rate. A stock whose price often stays flat has a lower chance of a rise and of a fall.
Apart from that the base rate is the same for every stock, so it is not a signal about any one of them.

MERIX has a model of its own, but shows its numbers only at the horizons where it was shown to guess better
than the base rate. That is decided by one single scoring on the data of 2015–2024, against criteria written
down beforehand. A horizon that did not pass, or was scored for information only, keeps showing the base rate.

## The result

The model was scored once, on 1 January 2027, on 2,498 sessions of 2015–2024. Most of it did not pass:

- **Single stocks, 1 session from the open: not passed.** The model is only slightly better than the base rate, and
  its percentages are further from what happened than the criteria allow.
- **Single stocks, 1 session against the close: not passed.** It was ruled out before the scoring, because the
  test would rarely recognise a model that is only slightly better. It would have failed anyway: its few figures of
  70% or more came true only 53% of the time.
- **VN-Index, 1 session from the open: not passed.** The model is not reliably better than the base rate.
- **5 and 21 sessions:** for information only, they cannot pass.
- **VN-Index, 1 session against the close: passed.** Its (squared) error is about 3% smaller than that of the base rate, and
  smaller in each of the three periods 2015–2017, 2018–2020 and 2021–2024.

Three things to know about the only one that passed:

- Its advantage comes mostly from the overnight gap. From the open to the close no advantage was found, so do not
  rely on it to buy after the open.
- Figures of 70% or more were too optimistic: 74% on average, while the VN-Index rose in 61% of those 140 cases
  (2016–2024), hardly more than in an ordinary session (56%).
- This is an exploratory check on past data. Only forecasts issued from now on can confirm it.

For about 43% of the stock sessions there was no forecast, mostly because the stock did not trade, so they are not in
the score. Delisted stocks are probably missing from the data. MERIX does not adjust the model and score it again on the same years,
because the score would no longer mean anything.

## Validated or not

- **Not validated:** the number is the base rate. On the pages these numbers are called **"Experimental"**.
- **Validated:** the number comes from the model, at a horizon that passed. Passing means it guesses better
  than the base rate on average, not that each forecast is right.

Each number looks like any other and is not dimmed; the page says once, close to the table, that the figures
are experimental. When the forecast table of a symbol holds both kinds, the experimental ones carry a \*. An old forecast is
experimental too.

## Three cases when reading a number

- **No forecast yet:** MERIX declines and says why. There is no number, only “–” in the cell.
- **Different from the base rate:** the number is blue, clearly above or below the base rate. The model gives a whole
  range for the chance of a rise, with 90% confidence, and the base rate lies outside it. Numbers of 70% or more are also shaded.
- **No different from the base rate:** the number is validated but has no colour. The base rate lies inside
  that range, so nothing sets this stock apart from the others. When that range is not reliable enough, MERIX does
  not show it and does not treat the number as different.

## When there is no forecast

A symbol can lack a forecast because it has fewer than 250 sessions of prices, had no price or no trade in the
session just before, is newly listed or has only just resumed trading after a long break, lacks some input data, or has a price
not yet adjusted for a corporate action. The cause is stated in the forecast part of the symbol's page. An empty cell is never replaced by 0% or 50%.

## Your watchlist

The star saves up to 100 symbols. While you are signed out, the list lives only in the browser of this
device: it does not reach other devices and may be lost when browser data is cleared. It is for your
own tracking, not a portfolio or a recommendation.

## Reading it right

A 60% chance of going up does not mean the price will certainly rise, nor that it will rise by 60%.
Read it together with the horizon, the session it starts from, and whether it is still experimental.
