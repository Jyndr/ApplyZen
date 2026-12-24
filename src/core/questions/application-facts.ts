// Only plain questions qualify for a deterministic answer. A qualifier such as
// "in sales" or "excluding internships" changes what the experience must prove.
export function applicationFact(label: string) {
  const text = label
    .trim()
    .replace(/\s+/g, ' ')
    .replace(/[?:*\s]+$/, '');
  if (
    /^(?:(?:do you have|have you had) (?:any )?)?(?:prior|previous|past)(?: work| professional)? experience$/i.test(
      text
    ) ||
    /^do you have (?:any )?(?:work|professional) experience$/i.test(text)
  )
    return 'priorExperience';
  if (
    /^(?:are you (?:currently|presently) (?:working|employed)(?: somewhere)?|are you employed(?: currently| right now)?|(?:what is your )?current employment status|do you have a (?:current )?job)$/i.test(
      text
    )
  )
    return 'currentEmployment';
  if (
    /^(?:(?:what is your |your )?preferred (?:work (?:mode|type|arrangement)|employment type)|(?:which|what) work (?:mode|type) do you prefer)$/i.test(
      text
    )
  )
    return 'workPreference';
  if (
    /^(?:how soon can you (?:join|start|begin)(?: us)?|when can you (?:join|start|begin)(?: us)?|joining timeline|availability|earliest start date|when are you available to start)$/i.test(
      text
    )
  )
    return 'availability';
  if (
    /^(?:(?:which|what) (?:position|role|job) are you applying for|(?:position|role) applied(?: for)?)$/i.test(
      text
    )
  )
    return 'positionApplied';
}

export function confirmsEmployment(row: Record<string, string>, current: boolean) {
  if (!row.company?.trim() || !(row.role?.trim() || row.employmentType?.trim())) return false;
  return !current || /^(?:present|current|ongoing|now)$/i.test(row.endDate?.trim() || '');
}
