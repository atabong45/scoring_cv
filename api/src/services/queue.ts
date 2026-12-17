// File de traitement en mémoire avec un nombre limité de tâches simultanées.
// Suffisant pour le MVP ; l'état durable est en base, et les documents non traités
// sont relancés au démarrage. Une file Redis (BullMQ) pourra la remplacer.

export class TaskQueue {
  private running = 0;
  private readonly waiting: (() => void)[] = [];

  constructor(private readonly concurrency: number) {}

  run<T>(task: () => Promise<T>): Promise<T> {
    return new Promise<T>((resolve, reject) => {
      const start = () => {
        this.running++;
        task()
          .then(resolve, reject)
          .finally(() => {
            this.running--;
            this.waiting.shift()?.();
          });
      };
      if (this.running < this.concurrency) start();
      else this.waiting.push(start);
    });
  }

  get size(): number {
    return this.running + this.waiting.length;
  }

  async idle(): Promise<void> {
    while (this.size > 0) await new Promise((r) => setTimeout(r, 20));
  }
}
