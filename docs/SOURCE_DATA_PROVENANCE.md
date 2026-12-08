# Source data provenance

## Meadow Windmill official narrative source

The checkpoint's internal `docs/STORY.md`, `docs/QUEST_DESIGN.md`, and
`docs/PROGRESSION.md` are empty. The supplied top-level archive
`ALL ASSET YANG DIPAKAI.zip` contains
`Naskah_Dialog_Greenvale_Map1_Interaktif (1).docx`, which documents Meadow
Windmill MQ-01 through MQ-10, their titles, NPCs, narrative triggers, and EXP
rewards. Those ten quest identities, titles, NPC names/roles, and EXP values
were transferred to:

- `src/data/villages/meadow-windmill/npcs.json`
- `src/data/villages/meadow-windmill/quests.json`

The dialogue document explicitly states the MQ-06 delivery amount of 30
harvested items. For objectives whose document describes one milestone but
does not specify an item quantity, `requiredCount: 1` represents one objective
completion event; it must not be interpreted as a source-specified delivery
quantity. MQ-03's narrative says water the first seed until it grows, while the
current objective enum has no crop-growth-ready objective; its data therefore
tracks the documented planting and watering actions, not a separate growth
completion signal. MQ-07 describes using the upgraded tool and harvesting the
next crop; the allowed objective enum has no tool-use objective, so the data
tracks the harvest milestone only. These are explicit limitations of the
current objective model, not additional gameplay mechanics. The narrative
labels MQ-02 and MQ-03 as simultaneously active, but the authoritative
GAME_LOGIC_SPEC requires an active main quest to lock every other quest from
the same NPC. Since both quests are assigned to Lily, the backend locking rule
requires them to be started sequentially; the specification takes precedence
over that narrative scheduling detail.

MQ-10 narrative requires the Harvest Festival sequence and reaching level 10
before the Hidden Oasis route opens. `unlocksVillage` records the documented
unlock target; the server must enforce the level-10 condition at quest
completion/unlock time.

## Missing source data

The supplied dialogue document ends at MQ-10. It does not contain MQ-11 through
MQ-30, the full Hidden Oasis / Hot Spring Pine quest lists, or authoritative
crop, seed, item, equipment, and reward definitions. Those remain unpopulated.
No later quests or item IDs should be invented to fill these gaps.
