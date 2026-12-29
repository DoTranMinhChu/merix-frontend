// Chép từ broker_intelligence `frontend/src/ide/IndicatorIDE.tsx` (`750b1eb`).

/** Công thức mở đầu của một bản nháp mới. */
export const STARTER = `indicator("My indicator", overlay = true)

input length = int(20, title = "Length")

average = ema(close, length)

plot(average, title = "EMA", color = "#60A5FA")
plotShape(crossover(close, average), "triangleUp")
`;
