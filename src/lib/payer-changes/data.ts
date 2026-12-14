/**
 * The data files behind /tools/payer-changes and the payer part of drug and code pages, checked against their shapes when the server loads them (a file
 * that does not match fails the build). Server only: the page passes rows to the browser after the password check.
 */
import "server-only";
import rawBiosimilars from "../../../data/preferred-biosimilars.json";
import rawPolicies from "../../../data/iv-iron-policies.json";
import rawChanges from "../../../data/payer-changes.json";
import { biosimilarMapSchema, type BiosimilarMap } from "./biosimilars";
import { currentPoliciesSchema, type CurrentPolicies } from "./current-policies";
import { payerChangesFileSchema, type PayerChangesFile } from "./types";

export const payerChanges: PayerChangesFile = payerChangesFileSchema.parse(rawChanges);
export const biosimilarMap: BiosimilarMap = biosimilarMapSchema.parse(rawBiosimilars);
export const ivIronPolicies: CurrentPolicies = currentPoliciesSchema.parse(rawPolicies);
