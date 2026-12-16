# Campioni cu ≤ 3 offers (PLAYTEST_2 C7)

Generat de `npx tsx scripts/team-attributes.ts --thin-offers`: 33 din 173 campioni.
Pentru chatul de date: unii par să aibă `offers` incomplete (exemplul din spec: Kennen, fără nimic de teamfight sau
engage, deși ultimate-ul lui e un engage de teamfight). O schimbare de date schimbă simularea, deci intră doar cu calibrare.

| Campion | Roluri | Offers |
|---|---|---|
| Riven | top | sideLanePressure 4, sustainedDamage 3 |
| Tryndamere | top | sideLanePressure 5, sustainedDamage 4 |
| Yone | mid / top | sideLanePressure 4, sustainedDamage 4 |
| Akali | mid | backlineAccess 4, burstDamage 4, sideLanePressure 3 |
| Akshan | mid / top | sideLanePressure 3, roamPressure 4, burstDamage 3 |
| Aphelios | adc | sustainedDamage 5, scaling 5, siege 4 |
| Briar | jungle | dive 4, backlineAccess 4, sustainedDamage 3 |
| Cassiopeia | mid / adc | sustainedDamage 5, zoneControl 4, scaling 5 |
| Ezreal | adc | poke 5, siege 3, scaling 3 |
| Fizz | mid | burstDamage 5, backlineAccess 4, pick 3 |
| Garen | top | sideLanePressure 4, sustainedDamage 3, frontline 2 |
| Gwen | top | antiTank 5, sideLanePressure 4, sustainedDamage 4 |
| Illaoi | top | sideLanePressure 4, sustainedDamage 4, frontline 2 |
| Jinx | adc | sustainedDamage 5, scaling 5, siege 4 |
| Kennen | top | sideLanePressure 2, burstDamage 3, earlyPrio 1 |
| Kha'Zix | jungle | pick 5, burstDamage 5, backlineAccess 4 |
| LeBlanc | mid | pick 5, burstDamage 5, roamPressure 4 |
| Lucian | adc | earlyPrio 4, burstDamage 4, sustainedDamage 3 |
| Nilah | adc | dive 4, followUp 4, sustainedDamage 3 |
| Pyke | support | pick 5, roamPressure 5, burstDamage 3 |
| Rengar | jungle / top | pick 5, burstDamage 5, backlineAccess 4 |
| Shaco | jungle | pick 4, burstDamage 4, zoneControl 2 |
| Talon | mid / jungle | roamPressure 5, burstDamage 5, backlineAccess 4 |
| Teemo | top | zoneControl 4, sideLanePressure 3, poke 3 |
| Twitch | adc | scaling 4, backlineAccess 3, sustainedDamage 4 |
| Veigar | mid | burstDamage 5, zoneControl 4, scaling 4 |
| Xayah | adc | sustainedDamage 4, antiDive 4, siege 3 |
| Xerath | mid | poke 5, siege 4, waveclear 4 |
| Yorick | top | sustainedDamage 3, sideLanePressure 5, waveclear 3 |
| Yunara | adc | sustainedDamage 5, scaling 5, siege 4 |
| Zeri | adc | sustainedDamage 5, scaling 5, poke 2 |
| Zoe | mid | pick 5, burstDamage 5, poke 3 |
| Zyra | support / jungle | zoneControl 5, objectiveControl 4, poke 3 |

## Goluri evidente

Văzute în capturile de draft (PLAYTEST_2 C7, după capturi), indiferent de numărul de offers:

| Campion | Offers acum | Ce pare să lipsească |
|---|---|---|
| Vi | burstDamage 3, engage 5, pick 4, backlineAccess 5, reliableCC 4, frontline 2 | `dive` (Vi e un diver clasic: Q + R pe carry) |
| Kennen | sideLanePressure 2, burstDamage 3, earlyPrio 1 | `engage` / teamfight (ultimate-ul e un engage de teamfight) |
| Jhin | pick 3, burstDamage 3, siege 3, followUp 2 | `sustainedDamage`, de verificat (acum are doar burst ca damage) |
