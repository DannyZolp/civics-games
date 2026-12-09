import { useQuery } from "@/hooks/useQuery";
import { QueryStatus } from "@/components/QueryStatus";

import { useState } from "react";
import { Modal } from "@mantine/core";
import { Redirect, useLocation } from "wouter";
import { useHistoryState } from "wouter/use-browser-location";
import { listCategories, createCategory } from "@/api/questions/categories";
import { QuestionPage } from "../QuestionPage";
import { ImportSourcePicker } from "@/components/ImportSourcePicker";
import { ImportQuestionText } from "./ImportQuestionText";
import { ImportQuestionReview } from "./ImportQuestionReview";
import { useQuestionHref } from "../useQuestionHref";
import { QuestionBank } from "../questions";

export function ImportQuestionPage({ step }: { step?: string }) {
  const [, navigate] = useLocation();
  const historyState = useHistoryState<{
    bankDistance?: number;
    fromPicker?: boolean;
  } | null>();
  const questionHref = useQuestionHref();
  const importLink = { label: "Import questions", href: questionHref("import") };
  const [text, setText] = useState("");
  const [source, setSource] = useState<string | File>();

  function next(step: "text" | "review") {
    const bankDistance = historyState?.bankDistance;
    navigate(questionHref("import", step), {
      state: {
        bankDistance: bankDistance ? bankDistance + 1 : undefined,
        fromPicker: step === "text",
      },
    });
  }

  function close() {
    if (historyState?.bankDistance) window.history.go(-historyState.bankDistance);
    else navigate(questionHref(), { replace: true });
  }

  function review(value: string | File) {
    setSource(value);
    next("review");
  }

  if (step === "review") {
    if (!source) return <Redirect to={importLink.href} replace />;
    return (
      <QuestionPage title="Review import" parent={importLink}>
        <Review source={source} onClose={close} />
      </QuestionPage>
    );
  }
  if (step !== undefined && step !== "text")
    return <QuestionPage title="Page not found" parent={importLink} />;
  return (
    <>
      <QuestionBank />
      <Modal
        opened
        onClose={close}
        title={step === "text" ? "Input Question Text" : "Import questions"}
        size="lg"
        centered
      >
        {step === "text" ? (
          <ImportQuestionText
            initialText={text}
            onTextChange={setText}
            onSubmit={review}
            onCancel={() =>
              historyState?.fromPicker
                ? window.history.back()
                : navigate(importLink.href, { replace: true })
            }
          />
        ) : (
          <ImportSourcePicker
            textLabel="Input Question Text"
            accept=".csv,text/csv"
            onTextInput={() => next("text")}
            onFileSelected={review}
          />
        )}
      </Modal>
    </>
  );
}

function Review({ source, onClose }: { source: string | File; onClose: () => void }) {
  const categories = useQuery(listCategories);
  if (!categories.data) return <QueryStatus {...categories} />;
  return (
    <ImportQuestionReview
      source={source}
      categories={categories.data}
      onCreateCategory={createCategory}
      onCancel={onClose}
    />
  );
}
