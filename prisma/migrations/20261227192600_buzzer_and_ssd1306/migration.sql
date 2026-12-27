-- Rename Active Buzzer to Passive Buzzer (idempotent)
UPDATE "devices"
SET "name" = 'Passive Buzzer', "updated_at" = NOW()
WHERE "id" = 'piezo-buzzer' AND "name" = 'Active Buzzer';

-- Ensure SSD1306 128x64 I2C OLED display exists in catalog (idempotent)
INSERT INTO "devices" ("id", "name", "category", "ref_prefix", "model", "art", "pins", "properties", "sort_order", "updated_at")
VALUES (
  'ssd1306-oled-128x64',
  'SSD1306 OLED Display 128×64',
  'Output',
  'OLED',
  'ssd1306Oled',
  'art/ssd1306-oled.svg',
  '[{"id":"gnd","name":"GND","x":-18,"y":-37},{"id":"vcc","name":"VCC","x":-6,"y":-37},{"id":"scl","name":"SCL","x":6,"y":-37},{"id":"sda","name":"SDA","x":18,"y":-37}]'::jsonb,
  '[{"id":"address","label":"I²C address","type":"string","default":"0x3C"},{"id":"color","label":"Pixel color","type":"select","default":"white","options":[{"label":"White","value":"white"},{"label":"Blue","value":"blue"},{"label":"Yellow / Blue","value":"yellow-blue"}]}]'::jsonb,
  (SELECT COALESCE(MAX("sort_order"), 0) + 1 FROM "devices"),
  NOW()
)
ON CONFLICT ("id") DO NOTHING;
