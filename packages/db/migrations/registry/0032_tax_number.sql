-- kind: contract
-- A school's tax number is named for what it is in every country (the India pack calls it a GSTIN in its label).
ALTER TABLE "schools" RENAME COLUMN "gstin" TO "tax_number";
