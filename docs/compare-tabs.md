# How TokenyTab compares open tabs

A price of ¥24 per person can beat a ¥99 team plan at four seats and lose at five. At six seats the team plan may be unavailable. A useful comparison keeps the unit, limit and original page together.

Try three fictional offers in [Pine](https://tokeny-ai.github.io/TokenyTab/compare/assets/quotes/pine.html), [Bay](https://tokeny-ai.github.io/TokenyTab/compare/assets/quotes/bay.html) and [Wheat](https://tokeny-ai.github.io/TokenyTab/compare/assets/quotes/wheat.html). The example pages are in Chinese. In the side panel, use `@` to reference each tab and send this prompt to a tool-capable model.

> Read the three selected tabs and report the monthly price for five people. Include each source URL, the listed unit, seat limits and arithmetic. If the terms are incomplete, mark the result unconfirmed.

| Fictional plan | 4 seats | 5 seats | 6 seats |
| --- | ---: | ---: | ---: |
| Pine, ¥24 per person per month | ¥96 | ¥120 | ¥144 |
| Bay, ¥99 per team per month | ¥99 | ¥99 | Over limit |
| Wheat, from ¥12 | Unconfirmed | Unconfirmed | Unconfirmed |

The table is the expected result from the fixture terms. Model output can vary. For deterministic results without a model, open the [local practice component](../src/ui/overlays/QuoteDemo.tsx) through Settings → About & Updates in 0.6.25 or later. It uses no tab content.

## Follow the request in the source

1. [Tab references](../src/ui/chat/references.ts) supply a tab identifier, title and URL. A visible reference does not guarantee that the page body was read. The alternative [Compare skill](../src/shared/features/skills.ts) asks the model to use `list_tabs` and `read_tabs`. Use a dedicated window with only your sample pages when trying the skill.
2. [The tools](../src/shared/ai/tools.ts) can list tab metadata and read selected pages concurrently. The default text budget is 8,000 characters per tab. A failed read returns an error for that tab. The page cards list successful reads.
3. [Text extraction](../src/shared/browser.ts) depends on accessible page content. Check for missing fees in embedded, collapsed or late-loading sections. Expand the tool activity and open the title on a [source card](../src/ui/cards/snapshot.tsx) to verify the original.
4. When an external model is used, the prompt and relevant page content can go to that provider. Use public samples for testing. See the [privacy policy](../PRIVACY.md).

## Contribute a reproducible case

Have a difficult example? Open [an issue](https://github.com/tokeny-ai/TokenyTab/issues/new/choose) with public or anonymized inputs, browser and extension versions, expected totals, and the step where behavior diverged. Please omit private page text, account data and credentials. To add a reusable tool, start with the [contribution guide](../CONTRIBUTING.md) and the [tool catalog](../src/shared/sitetools/catalog.ts).
