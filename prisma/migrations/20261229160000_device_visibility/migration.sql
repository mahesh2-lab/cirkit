ALTER TABLE "devices" ADD COLUMN "visible" BOOLEAN NOT NULL DEFAULT TRUE;

-- Preserve the existing hidden legacy catalog entries.
UPDATE "devices" SET "visible" = FALSE
WHERE "id" IN ('i2c-tmp102', 'spi-max6675', 'mq2-gas-sensor');
