'use strict';
const config = require('../config');

/**
 * Which members this portal is about.
 *
 * SS (Sanghrakshak Sangh), SS1 (Seva Sangh) and CT (Core Teams) belong to the LDP programme, not PSP.
 * Their members are excluded as SUBJECTS — absent from member lists, assignment, role
 * profiles and assessments — but people in those sanghs can still sign in and act as
 * an RP Creator or RP Approver for members elsewhere.
 */
/**
 * Only real members are shown anywhere: a code of one letter, M, T or C, then digits
 * (M00151, T00662, C00104). Accounts and other rows — MM008, EM001, E01070, YCL055 —
 * are left out of every list, though they can still sign in.
 */
const PERSON_CODE = /^[MTC][0-9]/i;
const isPersonCode = (code) => PERSON_CODE.test(String(code || '').trim());
function personCondition(alias = 'e') {
  return `(UPPER(TRIM(${alias}.emp_code)) REGEXP '^[MTC][0-9]')`;
}

function sqlCondition(alias = 'e') {
  const codes = config.excludedSanghs;
  if (!codes.length) return personCondition(alias);
  const quoted = codes.map((c) => `'${String(c).replace(/'/g, "''")}'`).join(',');
  return `(${alias}.sangh_code NOT IN (${quoted}) AND ${personCondition(alias)})`;
}

/** The inverse of sqlCondition() — matches only members of the LDP sanghs (SS/SS1/CT). */
function excludedSanghCondition(alias = 'e') {
  const codes = config.excludedSanghs;
  if (!codes.length) return '1=0';
  const quoted = codes.map((c) => `'${String(c).replace(/'/g, "''")}'`).join(',');
  return `(${alias}.sangh_code IN (${quoted}) AND ${personCondition(alias)})`;
}

module.exports = {
  sqlCondition, excludedSanghCondition, personCondition, isPersonCode,
  excluded: () => config.excludedSanghs,
};
