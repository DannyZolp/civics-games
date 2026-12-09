import { useSearchParams } from "wouter";

// Carry the bank's page and filters through question details and actions.
export function useQuestionHref() {
  const [params] = useSearchParams();
  const search = params.toString();
  return (...segments: string[]) => {
    const path = ["/questions", ...segments.map(encodeURIComponent)].join("/");
    return search ? `${path}?${search}` : path;
  };
}
