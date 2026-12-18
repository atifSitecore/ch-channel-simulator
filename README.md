# Content Hub channel simulator

A Sitecore Content Hub **External component** that turns a campaign's approved images and copy into channel-ready creatives (Meta, display, push, app, web and in-store), checks each one against its channel spec, and simulates what an integration layer would send and when.

It works on any Content Hub instance. Settings live in the component's Configuration JSON, and every setting has a default that follows the standard Content Hub and CMP schema.

## What it does

- **Pick a campaign, an image, copy and an offer.** Campaigns come from `M.CMP.Campaign`. Images come from the campaign's assets. Copy comes from its content items, including Ad, Social post, Email and Article types and their language variants.
- **Board of creatives.** Each format is drawn from the same image and copy. Crops come from the Content Hub CDN when the asset has a public link, and are done in the browser when it does not. Each creative shows size, weight, text direction and crop source checks.
- **Air-date timeline.** Lanes show the campaign window, the offer window and the image rights. Drag the playhead and every creative turns scheduled, live or withdrawn, the way a channel would treat it.
- **Payloads.** Each creative shows the request an integration layer would send (Meta Marketing API, DV360, a CleverTap-style push, the GraphQL pull for an app, a web `<img>`, a signage playlist), with the Content Hub record ids attached.
- **Events.** Saves made in Content Hub in the same browser refresh the board. Optionally, Content Hub actions can post to an ntfy.sh topic for a live feed. Buttons simulate an approval or an offer ending, for rehearsals.
- **Try different words.** Edit the headline, supporting line and button on the board without saving to Content Hub.

The component only reads from Content Hub. It runs as the signed-in user, so people only see campaigns and assets they are allowed to see.

## Install in Content Hub

1. `npm ci && npm run build`. This produces `dist/channel-simulator.js`, an ES module.
2. Make the bundle available, either way:
   - **Portal asset:** upload `channel-simulator.js` as a portal asset and wait for processing.
   - **CDN:** host the file anywhere public, for example a GitHub release or jsDelivr.
3. **Manage > Pages**: create a page (for example `Channel simulator`), or open a campaign details page. On **Layout**, add an **External** component.
4. In the component, choose **From asset** (portal asset) or **From path** (CDN URL).
5. Paste a configuration (see below) into **Configuration**, then **Save and close**.

On a campaign or asset details page the simulator opens on that campaign, and on that asset.

## Configuration

Everything is optional. An empty `{}` works on a standard instance. Common settings:

```json
{
  "title": "Channel simulator",
  "brand": {
    "name": "Acme",
    "color": "#0A66C2",
    "logo": 12345,
    "cta": { "en": "Shop now", "ar": "تسوّق الآن", "fr": "Acheter" },
    "site": "acme.com",
    "sites": { "Qatar": "acme.qa" }
  },
  "offer": {
    "definition": "My.Offer",
    "campaignRelation": "OfferToCampaign",
    "assetRelation": "OfferToAsset",
    "name": ["OfferName"], "code": ["OfferCode"], "start": ["StartDate"], "end": ["EndDate"]
  },
  "channel": { "definition": "My.DeliveryChannel", "campaignRelation": "DeliveryChannelToCampaign", "name": ["ChannelName"] },
  "marketLanguages": { "Qatar": ["ar", "en"], "Algeria": ["fr", "ar"], "France": "fr-FR" },
  "events": { "ntfyTopic": "a-long-random-topic-name" },
  "hideGroups": ["Retail"],
  "height": "calc(100vh - 160px)"
}
```

- `brand.logo` is a URL or an asset id. With an id, the asset's public link (or its preview) is used.
- `campaign`, `asset` and `content` hold definition, relation and property names, if your schema differs from the defaults in [`src/core/config.ts`](src/core/config.ts). Property lists are tried in order, and `*_Title` matches any content type prefix.
- `notice` is the banner at the top that says this is a custom component, not a standard Content Hub feature. Give your own `{ "title": "…", "body": "…" }`, or `false` to hide it. In Present mode only the title shows.
- **Market filter.** The Market chips come from the market tags on the campaign's images (`asset.marketRelation`, `MarketToAsset` by default). Picking a market shows that market's images plus images tagged for every market (`asset.globalMarkets`, default `Global`, `Group`, `All markets`, or untagged), and picks the first approved image for it. `marketLanguages` is optional: it maps a market to one language or culture, or a list of them for markets that work in several languages. The copy list narrows to those languages and Ad copy in the market's first language is picked. Languages only filter: they never hide images, because access is by market. Site links and payloads use the picked market. With no market tags, the filter is hidden.
- `formats` replaces the built-in format list. Each format has `id`, `group`, `name`, `w`, `h`, `lay` (`post`, `tall`, `mpu`, `wide`, `hero` or `strip`), and optional `maxKB`, `q` and `channelMatch`.

[`presets/ooredoo.json`](presets/ooredoo.json) is a complete example for an instance with custom Offer and Delivery Channel definitions.

### Live events (optional)

Create a Content Hub **Action** of type API call that POSTs to `https://ntfy.sh/<topic>`, with a body that includes the save-entity message. Add triggers for the changes you care about, for example a change to an asset's final lifecycle status, or an offer's end date. Set the same topic in `events.ntfyTopic`. ntfy topics are public, so use a long random name and send metadata only.

## Develop

```bash
cp .env.example .env.local    # CH_BASE and CH_TOKEN for a test instance (never commit)
npm install
npm run dev                   # http://localhost:5180/?preset=ooredoo
```

`/harness.html?preset=ooredoo` loads the built bundle exactly as Content Hub does.

Design notes are in [DESIGN.md](DESIGN.md). The `frontend-design` (Apache-2.0) and `ui-ux-pro-max` (MIT) skills used for the design review are in `.claude/skills/`, with their licences.

## Layout

```
src/core/   config, Content Hub API reads, loader, canvas renderer, phase logic, payloads, events
src/ui/     React app, creative canvas, timeline, styles (all scoped under .ccs)
src/external.tsx   Content Hub entry: createExternalRoot(container, clientBuilder)
src/main.tsx       local development entry
presets/    example configurations
```
