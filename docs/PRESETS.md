# ID photo presets: sources and open questions

Checked 17 Dec 2026. Data lives in `presets.json` (types in `types.ts`). Pixels are `round(mm × 300 / 25.4)`. Each preset also has `label_th` and `notes_th` (Thai display text; the app's default language is Thai).

**Rule for the app:** presets help with size and format only. Never call a result "compliant" or "accepted".

## Summary

| Preset | Size (mm) | px @300dpi | Head height | Background | Digital edits | Verified |
|---|---|---|---|---|---|---|
| US passport | 50.8 × 50.8 (2×2 in) | 600 × 600 | 25–35 mm (49–69%) | white / off-white | **No** | Yes |
| US visa | 2×2 in; digital 600–1200 px square, ≤240 kB JPEG | 600 × 600 | 50–69%, eyes 56–69% from bottom | white / off-white | **No** | Yes |
| UK passport (print) | 35 × 45 | 413 × 531 | 29–34 mm chin to crown (64–76%) | light grey or cream | **No** | Yes |
| UK passport (online) | ≥600 × 750 px, 50 KB–10 MB | n/a | n/a (gov.uk crops it) | plain light colour | **No, and do not crop** | Yes |
| Schengen visa | 35 × 45 | 413 × 531 | 32–36 mm chin to hairline (DE); eye to chin ≥13 mm (CZ) | bright, one colour | Unknown | Partly |
| Thailand visa | 35 × 45 | 413 × 531 | about 70% | white / off-white | Unknown | Partly |
| China visa | 33 × 48 | 390 × 567 | 28–33 mm, width 15–22 mm | white | Unknown | Yes |
| Japan visa | 45 × 45 (varies by embassy) | 531 × 531 | not given | white | Unknown | Partly |
| Thai 1-inch | 25 × 30 (variant 25 × 32.5) | 295 × 354 / 295 × 384 | our guess | white / blue | Unknown | No |
| Thai 1.5-inch | 30 × 40 | 354 × 472 | our guess | white / blue | Unknown | No |
| Thai 2-inch | 40 × 52.3 (variant 40 × 60) | 472 × 618 / 472 × 709 | our guess | white / blue | Unknown | No |
| Standard 35×45 generic | 35 × 45 | 413 × 531 | 70–80% (ICAO-style) | user choice | Unknown | No |

## What this means for the app

- **US and UK forbid any digital change.** For these presets, show a warning and turn off background replacement and adjustments by default (`digital_edits_allowed: "no"`).
- **UK online application says "do not crop".** For `uk-passport-digital`, export the original photo at full framing. Only check the pixel size and file size.
- **Thai passport and Thai ID card are left out on purpose.** The photo is taken in person at the consular or district office with biometrics, so users don't bring their own photo. Source: [Royal Thai Embassy Seoul](https://seoul.thaiembassy.org/en/publicservice/thai-national-passport).
- **Thai 1 / 1.5 / 2-inch sizes are shop conventions, not a government standard.** Sources disagree, so each has a default plus a variant where common. The labels are names, not real inches (1 inch would be 2.54 cm). Sources: [joelin.cc](https://joelin.cc/th/p/200023), [thaigraph.com](https://thaigraph.com/th/sizes/id-photo/). Some Thai sources also call 3.5×4.5 cm "1.5 inch"; that is the Standard 35×45 preset.

## Sources

- US passport: [travel.state.gov passport photos](https://travel.state.gov/content/travel/en/passports/requirements/photos.html)
- US visa: [composition template](https://travel.state.gov/content/travel/en/us-visas/visa-information-resources/photos/photo-composition-template.html), [digital image requirements](https://travel.state.gov/content/travel/en/us-visas/visa-information-resources/photos/digital-image-requirements.html)
- UK: [guidance for photographers](https://www.gov.uk/government/publications/passport-photos-guide-for-photographers/guidance-for-photographers), [digital photo rules](https://www.gov.uk/photos-for-passports/digital-photo-rules)
- Schengen: [Czech MFA](https://mzv.gov.cz/jnp/en/information_for_aliens/supporting_documents_overview/photo.html), [German mission Hong Kong (PDF)](https://hongkong.diplo.de/resource/blob/2572988/11fbf86d05a1668f0488a650e7d50aa6/biometric-passport-photos-d-e-data.pdf)
- Thailand visa: [MFA checklist (PDF)](https://image.mfa.go.th/mfa/0/nrpgTpGLMX/Checklist_Feb_2022/SMART_Visa_18_Feb_2022.pdf), [Royal Thai Embassy Singapore e-visa](https://singapore.thaiembassy.org/en/page/photograph-specifications-e-visa)
- China visa: [visaforchina.cn](https://visaforchina.cn/SGP2_EN/generalinformation/news/282849.shtml)
- Japan visa: [Embassy of Japan in India](https://www.mumbai.in.emb-japan.go.jp/en/visa/photo.html)

## TODO: verify before release

1. Schengen: choose the target consulate(s) and confirm head size, background and the editing rule.
2. Thailand e-visa: pixel and file-size limits (in a PDF we could not read). The 65–75% head range is our tolerance around "about 70%".
3. China: top margin rule and online (COVA) pixel and file limits.
4. Japan: 45×45 vs 35×45 by embassy; head size.
5. UK: current glasses rule.
6. Hex values for "off-white", "light grey" and "cream" are our approximations, not official colours.
7. Thai inch sizes: head-height range and the blue background hex are guesses. Confirm with a local photo studio or a target form.
