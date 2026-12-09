type FilterType = 'eq' | 'like';

export const createFieldsFilter = (filters: Record<string, any>, filtersRules: Partial<Record<string, FilterType>> = {}) => {
  const entries = Object.entries(filters).filter(
    ([_, v]) => v !== '' && v != null
  );

  return (values: Record<string, any>) =>
    entries.every(([key, filterValue]) => {
      const value = values[key];
      if (filtersRules[key] === 'like' && typeof value === 'string') {
        return value.includes(filterValue);
      }
      return value === filterValue;
    });
};
