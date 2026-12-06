// The AQZ MTF Alignment Fib Engine, loaded into AXIOM's Pine tab as a ready example.
export const AQZ_PINE = `//@version=5
indicator("AQZ MTF Alignment Fib Engine [Multi-TF]", overlay=true, max_lines_count=500, max_boxes_count=100, max_labels_count=500)

// ================= INPUT SETTINGS =================
grp_bias        = "1. Bias Source Settings"
bias_mode       = input.string("Auto (H4 Bias)", "Bias Source", options=["Auto (H4 Bias)", "Auto (Current Chart Timeframe)", "Force Bullish (Buy)", "Force Bearish (Sell)"], group=grp_bias)
htf_timeframe   = input.timeframe("240", "HTF Timeframe (Used if Auto H4 selected)", group=grp_bias)

grp_fib         = "2. Fib Colors & Thickness Settings"
pref_entry_col  = input.color(color.aqua, "Preferred Entry Color (0.5 & 0.625)", group=grp_fib)
navy_col        = input.color(color.navy, "Base & Extension Color (All Others)", group=grp_fib)
pref_entry_w    = input.int(2, "Preferred Entry Line Thickness", minval=1, maxval=5, group=grp_fib)
fibo_w          = input.int(1, "Regular Line Thickness", minval=1, maxval=5, group=grp_fib)
entry_box_col   = input.color(color.new(color.aqua, 80), "Preferred Entry Box Fill Color", group=grp_fib)
show_labels     = input.bool(false, "Show Numbers / Labels on Fib Levels", group=grp_fib)
line_length     = input.int(45, "Fib Line Forward Length (Bars)", minval=10, group=grp_fib)

grp_arrow       = "3. Arrow Styling Settings"
show_arrows     = input.bool(true, "Show In-Zone BUY / SELL Arrows", group=grp_arrow)
bull_arrow_col  = input.color(color.rgb(0, 150, 136), "BUY Arrow Color", group=grp_arrow)
bear_arrow_col  = input.color(color.rgb(242, 54, 69), "SELL Arrow Color", group=grp_arrow)

grp_dash        = "4. Dashboard & Alerts"
show_dashboard  = input.bool(true, "Display Status Dashboard Box", group=grp_dash)

// ================= 1. MACRO BIAS DETECTION =================
// Determine source timeframe
scan_tf = (bias_mode == "Auto (Current Chart Timeframe)") ? timeframe.period : htf_timeframe

[htf_o1, htf_h1, htf_l1, htf_c1, htf_t1] = request.security(syminfo.tickerid, scan_tf, [open[1], high[1], low[1], close[1], time[1]], lookahead=barmerge.lookahead_on)
[htf_o2, htf_h2, htf_l2, htf_c2]         = request.security(syminfo.tickerid, scan_tf, [open[2], high[2], low[2], close[2]], lookahead=barmerge.lookahead_on)

// AQZ Pattern Rules
htf_bull_engulf = (htf_c2 < htf_o2) and (htf_c1 > htf_o1) and (htf_c1 >= htf_h2) and (htf_o1 <= htf_c2)
htf_bear_engulf = (htf_c2 > htf_o2) and (htf_c1 < htf_o1) and (htf_c1 <= htf_l2) and (htf_o1 >= htf_c2)

htf_inside_bar  = (htf_h2 >= htf_h1) and (htf_l2 <= htf_l1)
htf_bull_inside = htf_inside_bar and (htf_c1 > htf_h2)
htf_bear_inside = htf_inside_bar and (htf_c1 < htf_l2)

var int auto_bias = 0 // +1 = Bullish, -1 = Bearish
htf_changed = ta.change(htf_t1)

if htf_changed
    if (htf_bull_engulf or htf_bull_inside) and auto_bias != 1
        auto_bias := 1
        alert("AQZ Alert: BULLISH Bias Confirmed on " + syminfo.ticker, alert.freq_once_per_bar)
    else if (htf_bear_engulf or htf_bear_inside) and auto_bias != -1
        auto_bias := -1
        alert("AQZ Alert: BEARISH Bias Confirmed on " + syminfo.ticker, alert.freq_once_per_bar)

// Fallback if no recent pattern on chart load
if auto_bias == 0
    auto_bias := (htf_c1 >= htf_o1) ? 1 : -1

active_bias = (bias_mode == "Force Bullish (Buy)") ? 1 : (bias_mode == "Force Bearish (Sell)") ? -1 : auto_bias

// ================= 2. LTF CANDLE FORMATION ENGINE =================
ltf_bull_engulf = (close[2] < open[2]) and (close[1] > open[1]) and (close[1] >= high[2]) and (open[1] <= close[2])
ltf_bear_engulf = (close[2] > open[2]) and (close[1] < open[1]) and (close[1] <= low[2]) and (open[1] >= close[2])

ltf_inside_bar  = (high[2] >= high[1]) and (low[2] <= low[1])
ltf_bull_inside = ltf_inside_bar and (close[1] > high[2])
ltf_bear_inside = ltf_inside_bar and (close[1] < low[2])

ltf_bull_aligned = (active_bias == 1)  and (ltf_bull_engulf or ltf_bull_inside)
ltf_bear_aligned = (active_bias == -1) and (ltf_bear_engulf or ltf_bear_inside)

var float ltf_anchor_0 = na
var float ltf_anchor_1 = na
var int   ltf_dir      = 0
var int   setup_bar    = 0

// Bullish Setup -> Anchor 0 at High, Anchor 1 at Low (Projects upside targets)
if ltf_bull_aligned
    ltf_dir      := 1
    ltf_anchor_0 := high[2]
    ltf_anchor_1 := low[2]
    setup_bar    := bar_index[1]
    alert("AQZ Signal: LTF Bullish Setup Formed on " + syminfo.ticker, alert.freq_once_per_bar)

// Bearish Setup -> Anchor 0 at Low, Anchor 1 at High (Projects downside targets)
if ltf_bear_aligned
    ltf_dir      := -1
    ltf_anchor_0 := low[2]
    ltf_anchor_1 := high[2]
    setup_bar    := bar_index[1]
    alert("AQZ Signal: LTF Bearish Setup Formed on " + syminfo.ticker, alert.freq_once_per_bar)

// Safe Fallback so chart is never blank
if na(ltf_anchor_0) or na(ltf_anchor_1)
    ltf_dir   := active_bias
    setup_bar := bar_index - 25
    if active_bias == 1
        ltf_anchor_0 := high[25]
        ltf_anchor_1 := low[25]
    else
        ltf_anchor_0 := low[25]
        ltf_anchor_1 := high[25]

// ================= 3. EXACT 46 FIBONACCI LEVELS =================
var float[] aqz_levels = array.from(
     0.0, 0.5, 0.625, 1.0,
     -0.5, -0.625, -1.5, -1.625, -2.5, -2.625,
     -3.5, -3.625, -4.5, -4.625, -5.5, -5.625,
     -6.5, -6.625, -7.5, -7.625, -8.5, -8.625,
     -9.5, -9.625, -10.5, -10.625, -11.5, -11.625,
     -12.5, -12.625, -13.5, -13.625, -14.5, -14.625,
     -15.5, -15.625, -16.5, -16.625, -17.5, -17.625,
     -18.5, -18.625, -19.5, -19.625, -20.5, -20.625
 )

var line[]  fib_lines    = array.new_line()
var label[] fib_labels   = array.new_label()
var label[] arrow_labels = array.new_label()
var box     entry_box    = na

clear_drawings() =>
    if array.size(fib_lines) > 0
        for i = 0 to array.size(fib_lines) - 1
            line.delete(array.get(fib_lines, i))
        array.clear(fib_lines)
    if array.size(fib_labels) > 0
        for i = 0 to array.size(fib_labels) - 1
            label.delete(array.get(fib_labels, i))
        array.clear(fib_labels)
    if array.size(arrow_labels) > 0
        for i = 0 to array.size(arrow_labels) - 1
            label.delete(array.get(arrow_labels, i))
        array.clear(arrow_labels)

// Render Aligned LTF Fibs & In-Zone Dealing Base Arrows
if barstate.islast and not na(ltf_anchor_0) and not na(ltf_anchor_1)
    clear_drawings()
    diff = ltf_anchor_1 - ltf_anchor_0
    
    start_x = math.max(setup_bar, bar_index - 100)
    end_x   = bar_index + line_length

    // 1. Draw 46 Fib Lines (Aqua for 0.5/0.625, Navy for all others)
    for i = 0 to array.size(aqz_levels) - 1
        lvl = array.get(aqz_levels, i)
        target_price = ltf_anchor_0 + (diff * lvl)
        is_pref_entry = (lvl == 0.5 or lvl == 0.625)
        
        lvl_color = is_pref_entry ? pref_entry_col : navy_col
        lvl_width = is_pref_entry ? pref_entry_w : fibo_w
        
        l = line.new(
             x1=start_x, y1=target_price,
             x2=end_x, y2=target_price,
             color=lvl_color,
             width=lvl_width,
             style=line.style_solid
         )
        array.push(fib_lines, l)
        
        // Exact Specification Description Labels
        if show_labels
            lbl_text = is_pref_entry ? str.tostring(target_price, "#.##") + " (Preferred Entry: " + str.tostring(lvl) + ")" : str.tostring(target_price, "#.##") + " (" + str.tostring(lvl) + ")"
            lb = label.new(
                 x=end_x, y=target_price,
                 text=lbl_text,
                 style=label.style_label_left,
                 textcolor=color.white,
                 color=lvl_color,
                 size=size.tiny
             )
            array.push(fib_labels, lb)

    // 2. Highlight Preferred Entry Box (0.500 to 0.625) in Aqua
    p_top = ltf_anchor_0 + (diff * 0.625)
    p_bot = ltf_anchor_0 + (diff * 0.500)
    if not na(entry_box)
        box.delete(entry_box)
    entry_box := box.new(
         left=start_x, top=math.max(p_top, p_bot),
         right=end_x, bottom=math.min(p_top, p_bot),
         border_color=pref_entry_col,
         bgcolor=entry_box_col
     )

    // 3. Render BUY / SELL Arrows STRICTLY on Candles Inside Dealing Base (0.500 to 0.790)
    if show_arrows and (ltf_dir == active_bias)
        db_050 = ltf_anchor_0 + (diff * 0.500)
        db_079 = ltf_anchor_0 + (diff * 0.790)
        db_max = math.max(db_050, db_079)
        db_min = math.min(db_050, db_079)
        
        for bar_idx = start_x to bar_index
            offset = bar_index - bar_idx
            c_high = high[offset]
            c_low  = low[offset]
            
            if (c_low <= db_max) and (c_high >= db_min)
                if active_bias == 1
                    arr = label.new(
                         x=bar_idx, y=c_low,
                         text="BUY",
                         style=label.style_label_up,
                         color=bull_arrow_col,
                         textcolor=color.white,
                         size=size.small
                     )
                    array.push(arrow_labels, arr)
                else if active_bias == -1
                    arr = label.new(
                         x=bar_idx, y=c_high,
                         text="SELL",
                         style=label.style_label_down,
                         color=bear_arrow_col,
                         textcolor=color.white,
                         size=size.small
                     )
                    array.push(arrow_labels, arr)

// ================= 4. REALTIME IN-ZONE ALERT =================
if not na(ltf_anchor_0) and not na(ltf_anchor_1) and (ltf_dir == active_bias)
    diff = ltf_anchor_1 - ltf_anchor_0
    db_050 = ltf_anchor_0 + (diff * 0.500)
    db_079 = ltf_anchor_0 + (diff * 0.790)
    db_max = math.max(db_050, db_079)
    db_min = math.min(db_050, db_079)
    
    in_zone_now = (low <= db_max) and (high >= db_min)
    if in_zone_now and not (low[1] <= db_max and high[1] >= db_min)
        dir_text = (active_bias == 1) ? "BUY" : "SELL"
        alert("AQZ Signal: Price ENTERED Dealing Base (0.50 - 0.79) for " + dir_text + "!", alert.freq_once_per_bar)

// ================= 5. ON-SCREEN STATUS DASHBOARD =================
var table dashboard = table.new(position.top_right, 2, 2, bgcolor=color.new(color.black, 20), border_color=color.gray, border_width=1)
if show_dashboard and barstate.islast
    tf_label = (bias_mode == "Auto (Current Chart Timeframe)") ? "Chart TF" : (bias_mode == "Auto (H4 Bias)") ? "H4" : "Manual"
    is_aligned = (ltf_dir == active_bias) and (ltf_dir != 0)
    
    table.cell(dashboard, 0, 0, "Bias Source (" + tf_label + "):", text_color=color.white, text_size=size.small)
    table.cell(dashboard, 1, 0, active_bias == 1 ? "BULLISH" : "BEARISH", 
               bgcolor=active_bias == 1 ? color.teal : color.maroon, 
               text_color=color.white, text_size=size.small)
    table.cell(dashboard, 0, 1, "Status:", text_color=color.white, text_size=size.small)
    table.cell(dashboard, 1, 1, is_aligned ? "ALIGNED & FIBBED" : "WAITING SETUP", 
               bgcolor=is_aligned ? color.teal : color.maroon, 
               text_color=color.white, text_size=size.small)`