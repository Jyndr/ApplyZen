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
    /^(?:(?:are you )?(?:currently|presently) (?:working|employed)(?: somewhere| in any (?:role|capacity))?|are you employed(?: currently| right now)?|(?:what is your )?current employment status|do you have a (?:current )?job)$/i.test(
      text
    )
  )
    return 'currentEmployment';
  if (
    /^(?:(?:what is your |your )?preferred (?:work (?:mode|type|arrangement)|employment type)|(?:which|what) work (?:mode|type|arrangement) do you prefer)$/i.test(
      text
    )
  )
    return 'workPreference';
  if (
    /^(?:how soon(?: after (?:an? |the )?(?:offer|acceptance))? can you (?:join|start|begin)(?: us)?|when can you (?:join|start|begin)(?: us)?|joining timeline|availability|(?:your )?(?:earliest|soonest) (?:possible )?(?:start|joining) date|(?:(?:what is )?(?:the |your )?)?(?:earliest|soonest) (?:calendar )?date you can (?:start|join|be onboarded)|when are you available to (?:start|join))$/i.test(
      text
    )
  )
    return 'availability';
  if (
    /^(?:(?:which|what) (?:position|role|job) (?:are you applying for|would you like to apply for|do you wish to apply for)|(?:select|choose) (?:your |the )?(?:position|role)(?: you are applying for)?|(?:position|role) applied(?: for)?)$/i.test(
      text
    )
  )
    return 'positionApplied';
}

export function confirmsEmployment(row: Record<string, string>, current: boolean) {
  if (!row.company?.trim() || !(row.role?.trim() || row.employmentType?.trim())) return false;
  return !current || /^(?:present|current|ongoing|now)$/i.test(row.endDate?.trim() || '');
}

export function isAcademicIdentifier(text: string) {
  return /\b(?:(?:student|university|college|school|institution|campus|academic|enrol(?:l)?ment|registration|matriculation|roll)\s+(?:roll\s+)?(?:id(?:entification)?|number|no|code)\b|student\s+#)/i.test(text);
}
