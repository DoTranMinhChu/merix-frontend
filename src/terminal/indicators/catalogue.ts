export const MOVING_AVERAGES = `indicator("WMA", overlay = true)
input length = int(20, min = 1)
input src = source(close)
plot(wma(src, length), title = "WMA", color = "#38BDF8")
`;

export const BOLLINGER = `indicator("Bollinger Bands", overlay = true)
input length = int(20, min = 2)
input deviations = float(2, min = 0.1)
input src = source(close)
b = bbands(src, length, deviations)
plot(b.upper, title = "Upper", color = "#60A5FA")
plot(b.middle, title = "Basis", color = "#FBBF24")
plot(b.lower, title = "Lower", color = "#60A5FA")
fill(b.lower, b.upper, color = "#60A5FA", opacity = 0.08, title = "Band")
`;

export const MACD = `indicator("MACD", overlay = false)
input fast = int(12, min = 1)
input slow = int(26, min = 1)
input smoothing = int(9, min = 1)
input src = source(close)
m = macd(src, fast, slow, smoothing)
plot(m.histogram, title = "Histogram", style = "histogram", color = "#64748B", pane = "macd")
plot(m.macd, title = "MACD", color = "#60A5FA", pane = "macd")
plot(m.signal, title = "Signal", color = "#F472B6", pane = "macd")
`;

export const STOCHASTIC = `indicator("Stochastic", overlay = false)
input k = int(14, min = 1)
input d = int(3, min = 1)
input smoothing = int(3, min = 1)
s = stochastic(k, d, smoothing)
plot(s.k, title = "%K", color = "#60A5FA", pane = "stoch")
plot(s.d, title = "%D", color = "#F472B6", pane = "stoch")
hline(80, title = "Overbought", color = "#64748B", lineStyle = "dashed", pane = "stoch")
hline(20, title = "Oversold", color = "#64748B", lineStyle = "dashed", pane = "stoch")
`;

export const ATR = `indicator("ATR", overlay = false)
input length = int(14, min = 1)
plot(atr(length), title = "ATR", color = "#FBBF24")
`;

export const ROC = `indicator("Rate of change", overlay = false)
input length = int(12, min = 1)
input src = source(close)
plot(roc(src, length), title = "ROC", color = "#22C55E", pane = "roc")
hline(0, title = "Zero", color = "#64748B", pane = "roc")
`;

export const MOMENTUM = `indicator("Momentum", overlay = false)
input length = int(10, min = 1)
input src = source(close)
plot(momentum(src, length), title = "Momentum", color = "#A78BFA", pane = "mom")
hline(0, title = "Zero", color = "#64748B", pane = "mom")
`;

export const DIRECTIONAL = `indicator("ADX", overlay = false)
input length = int(14, min = 1)
plot(adx(length), title = "ADX", color = "#FBBF24", pane = "adx")
plot(plusDI(length), title = "+DI", color = "#22C55E", pane = "adx")
plot(minusDI(length), title = "-DI", color = "#EF4444", pane = "adx")
hline(25, title = "Trending", color = "#64748B", lineStyle = "dashed", pane = "adx")
`;

export const STDEV = `indicator("Standard deviation", overlay = false)
input length = int(20, min = 2)
input src = source(close)
plot(stdev(src, length), title = "StDev", color = "#2DD4BF")
`;

export const WILDERS = `indicator("Wilder's MA", overlay = true)
input length = int(14, min = 1)
input src = source(close)
plot(wilders(src, length), title = "Wilders", color = "#F97316")
`;

/* Hàm dựng vì độ dài mặc định và màu đổi theo từng mục của danh mục. */
export const smaFormula = (
    length: number,
    color: string,
): string => `indicator("SMA", overlay = true)
input length = int(${length}, min = 1)
input src = source(close)
plot(sma(src, length), title = "SMA", color = "${color}")
`;

export const emaFormula = (
    length: number,
    color: string,
): string => `indicator("EMA", overlay = true)
input length = int(${length}, min = 1)
input src = source(close)
plot(ema(src, length), title = "EMA", color = "${color}")
`;

export const rsiFormula = (
    length: number,
    color: string,
): string => `indicator("RSI", overlay = false)
input length = int(${length}, min = 1)
input src = source(close)
plot(rsi(src, length), title = "RSI", color = "${color}")
hline(70, title = "Overbought", color = "#64748B", lineStyle = "dashed")
hline(50, title = "Middle", color = "#64748B", lineStyle = "dotted")
hline(30, title = "Oversold", color = "#64748B", lineStyle = "dashed")
`;

export const VOLUME_MA = `indicator("Volume MA", overlay = false)
input length = int(20, min = 1)
input src = source(volume)
plot(sma(src, length), title = "Volume MA", color = "#F59E0B")
`;

export const OBV = `indicator("OBV", overlay = false)
plot(cum(sign(change(close)) * volume), title = "OBV", color = "#38BDF8")
`;

// Tính theo phần của cả dòng tiền: không có dòng giảm thì ra 100, không chia cho 0.
export const MFI = `indicator("MFI", overlay = false)
input length = int(14, min = 1)
tp = (high + low + close) / 3
flow = tp * volume
rising = sum(iif(change(tp) > 0, flow, 0), length)
falling = sum(iif(change(tp) < 0, flow, 0), length)
plot(100 * rising / (rising + falling), title = "MFI", color = "#A78BFA")
hline(80, title = "Overbought", color = "#64748B", lineStyle = "dashed")
hline(20, title = "Oversold", color = "#64748B", lineStyle = "dashed")
`;

export const CCI = `indicator("CCI", overlay = false)
input length = int(20, min = 2)
plot(cci((high + low + close) / 3, length), title = "CCI", color = "#2DD4BF")
hline(100, title = "Upper", color = "#64748B", lineStyle = "dashed")
hline(0, title = "Zero", color = "#64748B", lineStyle = "dotted")
hline(-100, title = "Lower", color = "#64748B", lineStyle = "dashed")
`;

export const WILLIAMS_R = `indicator("Williams %R", overlay = false)
input length = int(14, min = 1)
top = highest(high, length)
bottom = lowest(low, length)
plot(-100 * (top - close) / (top - bottom), title = "%R", color = "#60A5FA")
hline(-20, title = "Overbought", color = "#64748B", lineStyle = "dashed")
hline(-80, title = "Oversold", color = "#64748B", lineStyle = "dashed")
`;

export const DONCHIAN = `indicator("Donchian Channels", overlay = true)
input length = int(20, min = 1)
top = highest(high, length)
bottom = lowest(low, length)
plot(top, title = "Upper", color = "#60A5FA")
plot((top + bottom) / 2, title = "Basis", color = "#F97316")
plot(bottom, title = "Lower", color = "#60A5FA")
fill(bottom, top, color = "#60A5FA", opacity = 0.08, title = "Channel")
`;

export const KELTNER = `indicator("Keltner Channels", overlay = true)
input length = int(20, min = 1)
input multiplier = float(2, min = 0.1)
input atrLength = int(10, min = 1)
input src = source(close)
basis = ema(src, length)
range = multiplier * atr(atrLength)
plot(basis + range, title = "Upper", color = "#60A5FA")
plot(basis, title = "Basis", color = "#FBBF24")
plot(basis - range, title = "Lower", color = "#60A5FA")
fill(basis - range, basis + range, color = "#60A5FA", opacity = 0.08, title = "Channel")
`;

export const SUPERTREND = `indicator("SuperTrend", overlay = true)
input length = int(10, min = 1)
input factor = float(3, min = 0.1)
st = supertrend(factor, length)
plot(st.line, title = "SuperTrend", color = "#22C55E", colors = colorWhen(st.direction > 0, "#22C55E", "#EF4444"))
`;

export const PARABOLIC_SAR = `indicator("Parabolic SAR", overlay = true)
input start = float(0.02, min = 0.001)
input increment = float(0.02, min = 0.001)
input maximum = float(0.2, min = 0.01)
plot(sar(start, increment, maximum), title = "SAR", color = "#F472B6", style = "dots")
`;

/* Độ dời 26 đếm cả nến hiện tại nên đường vẽ lệch 25 nến. `offset` chỉ dời chỗ vẽ, không đổi cách
   tính. */
/** Độ lệch lớn nhất (số nến) mà một đường được vẽ; lớp chỉ báo kẹp `offset` ở đây. */
export const MAX_OFFSET = 500;

export const ICHIMOKU = `indicator("Ichimoku Cloud", overlay = true)
input conversion = int(9, min = 1)
input base = int(26, min = 1)
input spanLength = int(52, min = 1)
input displacement = int(26, min = 1, max = ${MAX_OFFSET})
tenkan = (highest(high, conversion) + lowest(low, conversion)) / 2
kijun = (highest(high, base) + lowest(low, base)) / 2
spanA = (tenkan + kijun) / 2
spanB = (highest(high, spanLength) + lowest(low, spanLength)) / 2
plot(tenkan, title = "Conversion", color = "#2962FF")
plot(kijun, title = "Base", color = "#B71C1C")
plot(close, title = "Lagging", color = "#43A047", offset = 1 - displacement)
plot(spanA, title = "Lead 1", color = "#A5D6A7", offset = displacement - 1)
plot(spanB, title = "Lead 2", color = "#EF9A9A", offset = displacement - 1)
fill(spanA, spanB, color = "#43A047", opacity = 0.1, title = "Cloud", offset = displacement - 1)
`;

/* Chỉ có `input` cho hộp cài đặt; engine vẽ thẳng từ nến. */
export const VOLUME_PROFILE = `indicator("VPVR", overlay = true)
input rows = int(24, min = 10, max = 200)
input width = int(30, min = 5, max = 100)
input valueArea = int(70, min = 10, max = 100)
input placeLeft = bool(false)
input developingPoc = bool(false)
input excludeAuction = bool(false)
`;

/* Mốc lấy từ tháng dương lịch trước. Đỉnh, đáy tích luỹ lại từ nến đầu tháng, nên giá trị lùi một
   nến tại đó là của cả tháng trước.
   `start` đúng ở nến đầu chuỗi nhờ `nz`; tháng đầu chưa có mốc. Khoá tháng gồm cả năm, để hai tháng
   cùng số cách nhau một năm vẫn khác nhau. */
export const PIVOTS = `indicator("Pivot Points", overlay = true)
key = year() * 12 + month()
start = key != nz(ref(key, 1))
ph = valueWhen(start, ref(highestSince(start, high), 1))
pl = valueWhen(start, ref(lowestSince(start, low), 1))
pc = valueWhen(start, ref(close, 1))
p = (ph + pl + pc) / 3
plot(ph + 2 * (p - pl), title = "R3", color = "#EF4444", style = "stepLine")
plot(p + (ph - pl), title = "R2", color = "#EF4444", style = "stepLine")
plot(2 * p - pl, title = "R1", color = "#EF4444", style = "stepLine")
plot(p, title = "P", color = "#FBBF24", style = "stepLine")
plot(2 * p - ph, title = "S1", color = "#22C55E", style = "stepLine")
plot(p - (ph - pl), title = "S2", color = "#22C55E", style = "stepLine")
plot(pl - 2 * (ph - p), title = "S3", color = "#22C55E", style = "stepLine")
`;

/** Dải bao: SMA cộng, trừ một tỉ lệ phần trăm cố định. */
export const ENVELOPE = `indicator("Envelope", overlay = true)
input length = int(20, min = 1)
input percent = float(2.5, min = 0.1)
input src = source(close)
basis = sma(src, length)
upper = basis * (1 + percent / 100)
lower = basis * (1 - percent / 100)
plot(upper, title = "Upper", color = "#60A5FA")
plot(basis, title = "Basis", color = "#FBBF24")
plot(lower, title = "Lower", color = "#60A5FA")
fill(lower, upper, color = "#60A5FA", opacity = 0.06, title = "Band")
`;

/**
 * Số nến kể từ đỉnh (đáy) trong `length + 1` nến gần nhất, đổi ra 100 ở nến đỉnh và 0 sau `length`
 * nến.
 */
export const AROON = `indicator("Aroon", overlay = false)
input length = int(14, min = 1)
plot(100 * (length - highestBars(high, length + 1)) / length, title = "Aroon Up", color = "#22C55E", pane = "aroon")
plot(100 * (length - lowestBars(low, length + 1)) / length, title = "Aroon Down", color = "#EF4444", pane = "aroon")
`;

/** Vị trí của RSI trong khoảng cao–thấp của chính nó; RSI phẳng là khoảng trống. */
export const STOCH_RSI = `indicator("Stochastic RSI", overlay = false)
input rsiLength = int(14, min = 1)
input stochLength = int(14, min = 1)
input k = int(3, min = 1)
input d = int(3, min = 1)
r = rsi(close, rsiLength)
bottom = lowest(r, stochLength)
top = highest(r, stochLength)
kLine = sma(100 * (r - bottom) / (top - bottom), k)
plot(kLine, title = "%K", color = "#60A5FA", pane = "stochRsi")
plot(sma(kLine, d), title = "%D", color = "#F472B6", pane = "stochRsi")
hline(80, title = "Overbought", color = "#64748B", lineStyle = "dashed", pane = "stochRsi")
hline(20, title = "Oversold", color = "#64748B", lineStyle = "dashed", pane = "stochRsi")
`;

/** Dòng tiền Chaikin. Nến có cao bằng thấp có hệ số 0: khối lượng của nó chỉ vào mẫu số. */
export const CMF = `indicator("Chaikin Money Flow", overlay = false)
input length = int(20, min = 1)
mfm = iif(high == low, 0, ((close - low) - (high - close)) / (high - low))
plot(sum(mfm * volume, length) / sum(volume, length), title = "CMF", color = "#2DD4BF", pane = "cmf")
hline(0, title = "Zero", color = "#64748B", pane = "cmf")
`;
