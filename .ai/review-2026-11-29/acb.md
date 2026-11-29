# Review: `/acb` (ACB Calculator)

Reviewed on branch `fix/rent-vs-buy-preset-refresh` at `cabdc23`. Engine: `src/utils/acb/parser.ts`, `src/utils/acb/xlsx.ts`. UI: `src/components/acb/`.

## Verdict

The core arithmetic is sound for the simplest case: one brokerage, Canadian-dollar securities, plain buys and sells, whole shares. Outside that case the tool produces confident wrong numbers without telling the user: moving shares in kind to a TFSA/RRSP leaves their cost in the pool, the same security held at two brokerages is not pooled when one broker writes `VEQT.TO` and the other `VEQT`, and US-dollar positions are shown and totalled as if they were Canadian dollars with no warning. Several limits the project's own notes call "by design, surface in UI copy" (superficial losses, splits, transfer-outs) are not mentioned anywhere in the interface, and rows the parser does not understand are dropped without a count.

## Three premises in the review brief that do not match the code

These change what several of the requested checks mean, so they come first.

1. **The tool does not compute capital gains.** It computes the adjusted cost base (ACB) of what is still held. A sale reduces the pool pro rata; no proceeds, gain or loss is calculated or shown. The only "gain" the tool ever reports is the deemed gain when return of capital drives ACB below zero. A position that has been sold out disappears from the table entirely (`Main.tsx:196`, `HoldingsTable.tsx:53`), so the ACB of the shares sold, which is the number a user needs for Schedule 3, is never displayed.
2. **The "yearly table" is year-end ACB snapshots per security**, not gains by tax year. Columns: Year, Buys (qty), Sells (qty), End Shares, Cost Basis, ACB/share.
3. **There is no export.** `xlsx.ts` is a reader for Questrade spreadsheets. Nothing in the tool writes a file, builds a download link, or copies to the clipboard, so spreadsheet formula injection does not apply.

The tool accepts three inputs, not one: Wealthsimple CSV, Questrade XLSX, and Interactive Brokers (IBKR) activity-statement CSV. The page's metadata description still mentions only Wealthsimple (`src/app/acb/page.tsx:9-10`).

## How findings were established

- **reproduced**: I ran the engine on a small synthetic input through a throwaway test that mirrors the pipeline in `Main.tsx:168-195` (sort, drop registered accounts, build dated adjustments, compute holdings). Observed numbers are quoted.
- **traced**: read from the code, not executed.
- **suspected**: the code behaviour is certain but whether a real broker file triggers it is not. I had no real export from any of the three brokers. File shapes were inferred from the parser and from the fixtures in `parser.test.ts`.

All UI statements come from reading components. I did not run the dev server or a browser. Canadian tax rules cited here are from memory and were not checked against CRA text.

## Findings

### 1. Shares transferred out of a taxable account leave their cost behind — HIGH — reproduced

`src/utils/acb/parser.ts:799-807` (pooled engine), `:585-592` (per-account view), `:1022-1026` (yearly table).

A transfer row with a negative quantity reduces the share count and leaves the cost pool untouched. The most common real case is an in-kind contribution to a TFSA or RRSP at the same brokerage: the registered leg is filtered out (registered accounts are excluded), so only the outgoing leg remains.

Sequence (Wealthsimple CSV):

| Date       | Account        | Row                   | Quantity | Cash      |
| ---------- | -------------- | --------------------- | -------- | --------- |
| 2024-01-10 | non-registered | Trade BUY XEQT        | 100      | -1,000.00 |
| 2024-06-03 | non-registered | SecurityTransfer XEQT | -40      | 0         |
| 2024-06-03 | TFSA           | SecurityTransfer XEQT | 40       | 0         |

Observed: 60 shares, cost basis $1,000.00, ACB/share $16.67. Correct: 60 shares, $600.00, $10.00/share. The $400 belonging to the 40 shares that left stays in the pool, so a later sale understates the gain.

Variant: transfer all 100 out, then buy 100 at $20. Observed: 100 shares, $3,000.00, $30.00/share. Correct: $2,000.00, $20.00/share.

No alert, badge or copy mentions this. The transfer dialog lists incoming legs only (`transferLotsForSymbol`, `parser.ts:87-95`). `src/components/acb/AGENTS.md` lists it as a known limitation to "surface in UI copy where relevant"; it is not surfaced. From memory, an in-kind contribution to a registered plan is also a deemed sale at market value (gain taxable, loss denied); the tool says nothing about that either.

What it should do: remove cost pro rata on a transfer-out leg whose matching incoming leg is not in a non-registered uploaded account, or at minimum flag the security with a warning that its ACB is overstated. Note the internal-move case (finding 12) needs the two legs netted so the pool is not reduced.

Caveat: that Wealthsimple writes these moves as `SecurityTransfer` with a negative quantity is inferred from the engine and tests, which handle negative transfer legs explicitly (`parser.test.ts:956`, `:1773`).

### 2. The same security at two brokerages is not pooled — HIGH — reproduced

`src/utils/acb/parser.ts:325-394` (Questrade symbols kept as written), `:443-456` (IBKR), pooling by exact symbol string in `computeAdjustedHoldings`.

The page says holdings are "Pooled across all non-registered accounts and brokerages (CRA identical-property rule)" (`Main.tsx:285`) and "You can combine brokerages — holdings pool across all of them" (`Main.tsx:359-361`). Pooling is by exact ticker text. The Questrade fixture uses `XSB.TO` / `XEF.TO`; the IBKR and Wealthsimple fixtures use bare tickers (`VEQT`, `VCN`).

Sequence: Questrade buy 100 `VEQT.TO` for $5,000; IBKR buy 100 `VEQT` with basis $4,001.

Observed: two holdings, `VEQT` 100 shares at $40.01 and `VEQT.TO` 100 shares at $50.00. Correct: one holding, 200 shares, $9,001.00, $45.005/share.

Related, traced: the Questrade parser keeps only Buy, Sell and dividend rows (`:362-366`) and the IBKR parser keeps only stock trades (`:434-441`), so shares transferred between brokerages never appear as transfers on those two sides. Moving a position from Questrade to Wealthsimple leaves the Questrade shares in place and adds the Wealthsimple incoming leg on top, doubling the share count, and the transfer dialog tells the user to "leave $0" for moves between uploaded accounts (`TransferModal.tsx:48-54`).

What it should do: normalise exchange suffixes (or let the user merge symbols), and state plainly which brokers' transfers are not read.

### 3. US-dollar positions are shown as Canadian dollars with no warning — HIGH — reproduced

`src/utils/acb/parser.ts:490-505`, `src/components/acb/Main.tsx:197`, `:239`, `:390-399`.

The currency alert fires only for a symbol whose own transactions span more than one currency. A security traded only in USD raises nothing.

Sequence (IBKR): buy 70 `VT` in USD, basis 10,419.80; buy 100 `VCN` in CAD, basis 6,979.00.

Observed: symbols flagged for mixed currency: none. `VT` cost basis 10,419.80, rendered by the CAD formatter as `$10,419.80`. "Total cost basis" 17,398.80, a sum of US and Canadian dollars. Correct: each USD purchase converted at the rate on its date (from memory, the Bank of Canada rate on the transaction date is the accepted method); at roughly 1.37 the true figure for `VT` is near C$14,300.

AGENTS.md lists "FX conversion not handled" as a known limit. The defect is the silence: any holding whose currency is not CAD should be labelled with its currency and excluded from, or flagged in, the total.

### 4. IBKR parser reads columns by fixed position — HIGH if single-account statements lack the Account column — behaviour reproduced, file shape suspected

`src/utils/acb/parser.ts:434-456`.

The Trades section is read by position (currency = column 4, account = 5, symbol = 6, date = 7, quantity = 8, price = 9, basis = 13) and the header row is never consulted. Every fixture in `parser.test.ts`, including the one named single-account (`:567-576`), has an `Account` column. From memory, that column exists only in consolidated statements; an ordinary single-account activity statement has `...Currency,Symbol,Date/Time,Quantity,...`.

With such a file (one buy of 836 `VCN`, one sale of 100) the parse reports success. Observed first row: symbol `"2026-04-17, 11:23:59"`, account `"VCN"`, date `"836"`, quantity 69.78, price 69.87, type buy. The sale becomes a second "buy" under a different date-time symbol. Holdings: two rows named after timestamps, 69.78 and 71 shares.

The result is visibly garbage rather than subtly wrong, but there is no error and the tool is unusable for that file. What it should do: locate columns from the `Trades,Header,...` row, and reject the file when required columns are missing. Someone with a real single-account IBKR statement should confirm the header.

### 5. A negative sale quantity in a Wealthsimple file adds shares — HIGH if real exports sign sales — behaviour reproduced, file shape suspected

`src/utils/acb/parser.ts:297-306` (quantity taken as written), `:808-817`.

The Questrade and IBKR parsers take the absolute value of quantity (`:376`, `:447`); the Wealthsimple parser does not. All Wealthsimple fixtures use positive sale quantities. If a real export writes sales as negative:

Sequence: buy 100 at $10; `Trade,SELL,SHORT` with quantity -40.

Observed: 140 shares, cost basis $1,400.00, no warning. Correct: 60 shares, $600.00.

What it should do: take the absolute value for buy and sell rows, as the other two parsers do. One line, no downside.

### 6. Fractional shares: selling everything raises a false "missing history" alarm or leaves a ghost holding — MEDIUM — reproduced

`src/utils/acb/parser.ts:808` (`tx.quantity > shares`, exact comparison), `Main.tsx:196`, `:248`.

Share counts are summed in binary floating point and then compared exactly.

- Buys 0.7 + 0.1, sell 0.8. Observed: flagged oversold, which shows the alert "Sales exceed recorded purchases ... purchase history is missing". Nothing is missing.
- Buys 0.1 + 0.2, sell 0.3. Observed: a holding of 5.55e-17 shares with cost 5.55e-16 remains. It passes the `shares > 0` filter, so it is listed (as 0 shares at $10.00/share) and counted in the holdings total.
- 2,000 random trials through the CSV parser, each 12 buys of 0.0001-9.9999 shares followed by a sale of the exact decimal total: 449 false oversold flags (22%), 461 ghost holdings (23%), 1,090 clean.

The dollar figures are not materially wrong (the pool is zero either way), but the oversold flag is sticky: if the user buys again, the row carries a "missing history" badge and the alert tells them their ACB is understated. Fractional shares are routine at Wealthsimple.

What it should do: compare with a tolerance (for example 1e-9 shares) and snap residual shares below it to zero.

### 7. Shares transferred in and partly sold the same day get the whole opening cost on the remainder — MEDIUM — reproduced

`src/utils/acb/parser.ts:784` (same-day transactions always run before same-day adjustments).

The opening cost the user enters for a transferred-in lot is applied on the lot's date, after every transaction on that date.

Sequence: 2024-03-01 transfer in 100 `ABC`; same day sell 50; opening ACB entered as $1,000.

Observed: 50 shares, $1,000.00, $20.00/share. Correct: 50 shares, $500.00, $10.00/share. The sale is allocated over a $0 pool and the full $1,000 then lands on the 50 shares left.

What it should do: apply an opening-lot cost together with its transfer leg. The "transactions first" rule is reasonable for the December 31 T3 entry and is pinned by a test, so the fix should distinguish the two kinds of adjustment.

### 8. Return of capital is applied on December 31, after that year's sales — MEDIUM — reproduced

`src/utils/acb/parser.ts:698-700`.

Sequence: buy 100 at $10 in 2023; sell 50 on 2024-06-01; T3 for 2024 with Box 42 = $100.

Observed: 50 shares, $400.00, $8.00/share. If the $100 was paid before the June sale (it was earned on 100 shares), the correct figure is $450.00, $9.00/share: the pool drops to $900 first, then half of it leaves with the sale. The tool is exact only when no shares are sold during the year. The yearly table shows the same $400.

A deliberate simplification (one annual figure from the slip), but the interface does not say so. It should warn when a T3 year also contains a sale of that security.

### 9. Rows the parser does not understand are dropped with no count or notice — MEDIUM — reproduced

`src/utils/acb/parser.ts:212-229`, `:292`, `:296`, `:305`, `:362-366`, `:434-441`.

Wealthsimple file with seven rows: one normal buy, then `Trade,SELL,LONG`, `StockSplit`, `CorporateAction`, `ReinvestedDividend`, `ReturnOfCapital`, and a buy with quantity written `(5)`. Observed: two transactions returned. Five rows vanished silently. The `(5)` row was kept as a buy of **0 shares costing $50**, which adds $50 to the pool with no shares.

Questrade sheet with a Buy followed by rows whose action is `REI` (reinvestment), `TFO` (transfer out) and `DIS` (distribution): observed one transaction, the Buy. The action codes are from memory, but any action other than Buy or Sell is dropped, so reinvested-distribution purchases, transfers and split adjustments at Questrade never reach the pool. IBKR: everything except stock trades is dropped, including corporate actions and transfers.

The activity-type names above are invented to exercise the code; what real exports call these events is unknown to me. The defect holds regardless: the user is never told that N rows were ignored or what kinds they were. A split silently ignored leaves the share count wrong until a later sale trips the oversold alarm, or never.

What it should do: return the skipped rows with their raw type, and show "N rows ignored: 3 StockSplit, ..." next to the file. Treat an unparseable quantity as an error for that row, not zero.

### 10. Documented limits are not surfaced: superficial losses, splits and mergers — MEDIUM — traced (superficial-loss number reproduced)

`src/components/acb/Main.tsx:284-291`, `:355-369`. `grep` for "superficial", "split" and "settlement" across the ACB components and page returns nothing.

Sequence: buy 100 at $50; sell 100 at $30 on 2024-03-01; buy 100 at $32 on 2024-03-10.

Observed: 100 shares, $3,200.00, $32.00/share. Under the superficial-loss rule (from memory: repurchase within 30 days either side and still held 30 days after), the $2,000 loss is denied and added to the new shares: $5,200.00, $52.00/share.

Not handling the rule is a stated scope limit. Not telling the user is the defect, since the output looks authoritative. One paragraph of copy listing what the tool does not do would cover this finding and parts of 1, 3 and 9. The sequence is also mechanically detectable (sale followed by a buy of the same symbol within 30 days) for a targeted warning.

### 11. Registered-account detection misfires both ways and cannot be corrected — MEDIUM — regex reproduced, broker strings suspected

`src/utils/acb/parser.ts:140`, `src/components/acb/AccountTypeMarker.tsx:45`, `Main.tsx:223-226`.

Observed results of the detection for account-type strings:

- Treated as **taxable** (so trades are pooled into ACB): "Tax-Free Savings Account", "Tax Free Savings Account", "Registered Retirement Income Fund", "Registered Education Savings Plan", "First Home Savings Account", "RIF", "Individual RIF", "RSP", "Spousal RSP".
- Treated as **registered** (so trades are excluded): "Simplified Employee" and "Corporate - Qualified" (both contain "lif"), "Correspondent" (contains "resp").

The only long form recognised is "Registered Retirement Savings Plan", which the IBKR fixture shows is how IBKR labels an RRSP. If IBKR labels a TFSA the same way ("Tax-Free Savings Account", my inference, not seen), a single-account IBKR TFSA statement is pooled as taxable. Questrade's "RIF"/"RSP" spellings are from memory.

The manual toggle is offered only for accounts whose type is empty; an account with any detected type is shown read-only. So a wrong detection in either direction has no remedy in the interface.

What it should do: match on word boundaries, add the long forms and RIF/RSP, and let the user override any account.

### 12. Opening costs are stored by position, so adding a file moves them to a different lot — MEDIUM — reproduced

`src/utils/acb/parser.ts:694-697`, `Main.tsx:151-155`, `:185-192`, `TransferModal.tsx:30-33`.

Opening costs are kept as a list per symbol and paired with transferred-in lots by index after sorting lots by date.

Sequence: upload a file with one transfer-in of 100 `ABC` on 2024-05-01 and enter $5,000. Then upload an older file containing a transfer-in of 10 `ABC` on 2022-02-01.

Observed before: `$5,000 on 2024-05-01`. Observed after: `$5,000 on 2022-02-01`. The amount now belongs to the 10-share lot two years earlier, and the 100-share lot has no cost. Any sale between the two dates is then allocated over the wrong pool. The same shift happens when a file is removed or an account is toggled between registered and taxable.

What it should do: key each entry by something stable (account + date + quantity).

### 13. A move between two of your own taxable accounts permanently suppresses deemed gains — LOW/MEDIUM — reproduced

`Main.tsx:185-192`, `parser.ts:818-834`.

The transfer dialog says to leave $0 for moves between uploaded accounts. A symbol with any incoming lot at $0 is treated as "incomplete", and incomplete symbols never report a deemed gain.

Sequence: buy 100 at $10 in account A; transfer 100 from A to B (both taxable, both uploaded); T3 for 2024 with Box 42 = $1,500.

Observed with the transfer rows: cost basis $0, deemed gain $0. Observed without them: cost basis $0, deemed gain $500 for 2024. The correct answer is $500 in both cases. Following the on-screen instruction hides a taxable amount. A lot whose true opening cost is $0 has the same problem.

### 14. Same-day order depends on row order in the file — LOW (MEDIUM if any broker exports newest-first) — reproduced

`Main.tsx:168-170`, `parser.ts:508-516`, `:453` (IBKR time of day discarded).

Sorting is by date only and otherwise keeps file order.

- Buy 100, later buy 100 and sell 200 on the same day. Oldest-first file: 0 shares (correct). Same rows newest-first: 100 shares, $2,000.00, flagged oversold.
- Buy 100 at $10, then on one day sell 50 and buy 50 at $20. One order gives $1,500.00, the reverse gives $1,333.33.

I could not confirm the row order of any real export. IBKR supplies a time that would settle the order and it is thrown away.

### 15. Editing a row in the file preview does not do what it appears to — MEDIUM — reproduced (engine), UI traced

`parser.ts:560-564`, `src/components/acb/FilePreviewModal.tsx:114`, `:131`.

The preview lets the user edit type, quantity and price. Cost comes from the net cash amount whenever it is present, and that field is neither shown nor editable.

Row: buy 10 at $40, net cash -$400. Observed: original $400.00 / $40.00 per share. Price edited to $99: unchanged, $400.00 / $40.00. Quantity edited to 5: 5 shares, $400.00, $80.00 per share.

A user correcting a price sees no effect; a user correcting a quantity silently changes ACB/share. Every Wealthsimple and Questrade trade carries net cash, so this is the normal case.

### 16. T3 entry edge cases — LOW — reproduced

`parser.ts:698-700`, `:818-834`, `src/components/acb/T3Modal.tsx:82`.

- A phantom distribution entered for a year when no shares were held stays in the pool. First buy 2024 (100 at $10), phantom $300 entered for 2020: observed $1,300.00, $13.00/share. Sold out in 2023, rebought 2024 at $20, phantom $300 entered for 2023: observed $2,300.00 instead of $2,000.00. Return of capital in the same situation is clamped away (observed $2,000.00), so the two directions are inconsistent.
- Clearing the year field stores year 0; the adjustment is dated `0-12-31` and applied before all history.
- A sale on December 31 is processed before that day's T3 adjustment. Buy 100 at $10, sell 50 on 2024-12-31, phantom $200: observed $700.00 on 50 shares ($14.00); if the distribution was received on all 100 shares the figure is $600.00.

### 17. Older Wealthsimple layout loses all dates — LOW — reproduced

`parser.ts:250`, `:532`.

Only a `transaction_date` header is recognised. A file with `Date,Symbol,Quantity,Price,Type` parses successfully with every date empty: rows are processed in file order, the yearly table shows one "Unknown" year, and uploading the same file twice is not detected as an overlap (observed `false`), doubling every position.

### 18. A quoted field containing a line break loses the row's numbers — LOW — reproduced

`parser.ts:232` (lines are split before quotes are considered).

A buy of 100 shares whose name field is `"iShares⏎Core Equity"`: observed a buy of 0 shares, price 0, no cost; the 100 shares are gone with no error. Whether any export contains multi-line fields is unknown.

### 19. Yearly table counts transfers as buys, including negative ones — LOW — reproduced

`parser.ts:1026`.

Buy 100 in 2023, transfer out 40 in 2024. Observed 2024 row: "Buys (qty)" = **-40**. In the finding-1 variant (buy 100, transfer out 100, buy 100 in one year) the column reads 100 although 200 were bought. Year-end snapshots also use trade date; from memory the CRA treats settlement date as the disposition date, which matters only for trades in the last days of December, and the tool reads `settlement_date` nowhere.

### 20. Spreadsheet reader: an empty self-closing cell swallows the next cell — LOW — reproduced (synthetic), relevance suspected

`src/utils/acb/xlsx.ts:146`.

Row `<c r="A2" s="1"/><c r="B2" t="str"><v>XSB.TO</v></c><c r="C2"><v>5</v></c>`. Observed: `["XSB.TO", "", "5"]`; the ticker lands in column A and column B is empty. Expected `["", "XSB.TO", "5"]`. Excel writes styled empty cells this way; whether Questrade's generator does is unknown. Also traced: a date stored as a numeric serial would pass through `.slice(0, 10)` (`parser.ts:381`) as a number string, not a date, and ZIP64 archives are not supported (irrelevant at these sizes).

### 21. Transferred-in shares with no cost show a confident ACB once anything is bought — LOW — reproduced

`parser.ts:628-632`.

Transfer in 100 shares (no cost entered), buy 10 at $10. Observed: 110 shares, $100.00, **$0.91/share**, with a small "100 transferred" badge. Before the buy the cell is blank, which is the honest display. It should stay blank or be marked until the opening cost is entered.

### 22. Usability gaps established from the code — LOW — traced

- Sold-out positions vanish, so the ACB of what was sold cannot be read back (see premise 1). This is the single largest gap between what the tool shows and what a tax filer needs.
- Unknown IBKR sub-accounts default to non-registered until marked (`AccountTypeMarker.tsx:68`); the alert does prompt for this.
- "Total cost basis" is rounded to whole dollars while rows show cents (`SummaryBar.tsx:51`); cosmetic.

## ACB rules: what the tool handles

| Rule | Status |
| --- | --- |
| Average cost across buys | Handled |
| Commissions in cost of buys | Handled (cost = absolute net cash) |
| Sale reduces pool pro rata, ACB/share unchanged | Handled |
| Selling to zero resets the pool | Handled (false alarms with fractional shares, finding 6) |
| Pooling across taxable accounts at one brokerage | Handled |
| Pooling across brokerages | Only when ticker text matches exactly (finding 2) |
| Registered accounts excluded | Handled when detected; detection gaps, no override (finding 11) |
| Return of capital reduces ACB | Handled via manual T3 entry, dated Dec 31 (finding 8) |
| Negative ACB becomes a deemed gain | Handled, with alert; suppressed after internal moves (finding 13) |
| Reinvested / phantom distributions add to ACB | Handled via manual T3 entry only |
| Transfers in | Handled with a badge; cost entered by hand (findings 7, 12, 21) |
| Sales exceeding recorded shares | Handled with a warning |
| Same security in two currencies | Warning only |
| Security held only in a foreign currency | Not handled, no warning (finding 3) |
| Transfers out, including to registered accounts | Not handled, no warning (finding 1) |
| Superficial losses | Not handled, no warning (finding 10) |
| Splits, consolidations, mergers, spin-offs | Not handled, rows dropped silently (finding 9) |
| Reinvested-dividend purchases as their own row type | Not handled unless the broker writes them as ordinary buys (unverified) |
| Commissions reducing proceeds on sales | Not applicable (no proceeds computed) |
| Realized gains and losses per sale or per tax year | Not computed |
| Options, short sales | Not handled; such rows are dropped |
| Settlement date for year-end trades | Not handled (trade date used) |

## Test gaps

- No test file for `Main.tsx`, where the pipeline is wired, alerts are decided and totals are summed. Findings 2, 3, 12 and 13 all live in that wiring.
- No Playwright coverage of `/acb` (`e2e/app.spec.ts` does not mention it).
- No fixture taken from a real Wealthsimple export. The IBKR "single-account" fixture has the consolidated layout.
- No test for: a transfer-out followed by a check of the remaining cost; two brokers with the same security; a USD-only holding; fractional-share sell-all; same-day transfer-in and sale; negative sale quantity; rows that should be reported as skipped.
- Several tests pin behaviour that is questionable rather than correct: "clamps transfer-out legs at zero shares without touching the pool" (`parser.test.ts:956`), "skips Trade rows with unexpected sub-type/direction combinations", and "settles same-day transactions before adjustments" (right for T3, wrong for opening lots). Fixes will need these tests changed deliberately.
- `xlsx.ts` has no test with self-closing cells or numeric date cells.

## Checked and found correct

- **Privacy.** No `fetch`, XHR, beacon, WebSocket or analytics call in the ACB code or the root layout. Files are read with `File.text()` / `arrayBuffer()` and held in React state only; nothing is written to localStorage (only the colour scheme and disclaimer flag are, elsewhere). Fonts are bundled at build time. "Nothing is uploaded" is accurate as far as the source shows.
- Basic pool arithmetic: buys add absolute net cash (so commission is included); partial sale keeps ACB/share; selling to zero empties the pool.
- Deemed gain is attributed to the year of the T3 entry and excluded from the cost total, with a clear alert.
- The last row of the yearly table equals the holdings row in every case I ran; both use the same ordering and clamps.
- CSV basics: byte-order mark, CRLF, quoted fields containing commas, header case. Dates are kept as text, so there is no time-zone shift.
- Registered accounts are listed as excluded rather than disappearing.
- Overlapping files for the same account raise a warning, including when ranges merely touch.
- The per-account tab is labelled as unadjusted and for reconciliation only.
- Malformed spreadsheets and unreadable files produce a per-file error instead of a crash.

## Could not check

- A real Wealthsimple export: the sign of sale quantities, the values in `direction`, account-type strings, the activity types used for reinvested dividends, splits, return of capital and options, row order, and the currency of `net_cash_amount` on USD trades. Findings 1, 5, 9, 14 and 18 depend partly on these.
- A real Questrade export: action codes, whether dates are text or serial numbers, whether empty cells are self-closing.
- A real single-account IBKR statement: the Trades header (finding 4) and the Customer Type text for TFSA, RRIF, RESP and FHSA (finding 11).
- Anything rendered: layout, focus order, keyboard use, screen-reader output, dark mode. No dev server or browser was run, per the constraints.
- The deflate path of the spreadsheet reader (`DecompressionStream`); my reproduction used an uncompressed archive.
- CRA rules are stated from memory: identical-property averaging, return of capital and negative ACB, superficial loss, deemed disposition on in-kind transfers to registered plans, settlement-date timing, and Bank of Canada rates for conversion.
- The full test suite was not rerun, as instructed. Only the throwaway test was run; it has been deleted.
