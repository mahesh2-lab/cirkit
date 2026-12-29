-- Remove retired catalog entries only; retain every saved project.
DELETE FROM "devices" WHERE "id" IN ('arduino-nano', 'arduino-pro-mini', 'arduino-pro-mini-3v3');
