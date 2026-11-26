-- Recalculate the displayed changes from the two visitor counts in this recalled table.
UPDATE public.past_paper_questions AS question
SET task1_visual_data = jsonb_set(question.task1_visual_data, '{rows}', (
  SELECT jsonb_agg(
    jsonb_set(entry, '{3}', to_jsonb(round(
      ((entry ->> 2)::numeric - (entry ->> 1)::numeric) * 100
        / nullif((entry ->> 1)::numeric, 0),
      1
    )::text || '%'))
    ORDER BY row_number
  )
  FROM jsonb_array_elements(question.task1_visual_data -> 'rows')
    WITH ORDINALITY AS rows(entry, row_number)
))
WHERE question.id = '4fd0fea9-6b09-4a54-bfdf-73ae2b3d854f'
  AND question.task_type = 'task1_academic'
  AND question.task1_visual_data -> 'rows'
    = '[["New Zealand",507000,606000,"110%"],["The UK",340000,643000,"70%"],["The US",33000,45600,"38%"],["Indonesia",257000,650000,"198%"],["Thailand",150000,430000,"168%"],["Fiji",107000,270000,"160%"],["China",86000,304000,"256%"]]'::jsonb;
