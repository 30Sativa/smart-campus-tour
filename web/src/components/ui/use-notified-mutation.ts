import { useMutation, useQueryClient } from '@tanstack/react-query'
import { notify, type ToastInput } from './toast-store'

/** A write that ends with one notification saying what was saved, then refreshes what it changed; refusals stay on the form. */
export function useNotifiedMutation<T, R>(run: (input: T) => Promise<R>, invalidate: readonly unknown[], done: (input: T, result: R) => ToastInput,
  alsoInvalidate: readonly (readonly unknown[])[] = []) {
  const client = useQueryClient()
  return useMutation({
    mutationFn: run,
    onSuccess: (result, input) => {
      notify(done(input, result))
      return Promise.all([invalidate, ...alsoInvalidate].map(queryKey => client.invalidateQueries({ queryKey })))
    },
  })
}
