Call agentation_watch_annotations in a loop.
For each annotation: read its thread, acknowledge actionable work, and then delegate the actual programming task to a subagent.
You may use as many parallel subagents as there are annotations.
Once the agent is complete, you may resolve the annotation.
Continue watching until I stop the prompt.
