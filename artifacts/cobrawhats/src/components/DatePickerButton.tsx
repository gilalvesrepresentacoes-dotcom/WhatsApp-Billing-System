import * as React from "react"
import { format, parseISO } from "date-fns"
import { ptBR } from "date-fns/locale"
import { CalendarIcon } from "lucide-react"
import { Calendar } from "@/components/ui/calendar"
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover"
import { Button } from "@/components/ui/button"
import { cn } from "@/lib/utils"

interface DatePickerButtonProps {
  value: string
  onChange: (value: string) => void
  placeholder?: string
  "data-testid"?: string
}

export function DatePickerButton({ value, onChange, placeholder = "dd/mm/aaaa", ...rest }: DatePickerButtonProps) {
  const [open, setOpen] = React.useState(false)

  const selected = value ? parseISO(value) : undefined

  const handleSelect = (day: Date | undefined) => {
    onChange(day ? format(day, "yyyy-MM-dd") : "")
    setOpen(false)
  }

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button
          variant="outline"
          size="sm"
          data-testid={rest["data-testid"]}
          className={cn(
            "h-7 px-2 gap-1.5 text-xs font-normal justify-start min-w-[120px]",
            !selected && "text-muted-foreground"
          )}
        >
          <CalendarIcon className="h-3.5 w-3.5 shrink-0" />
          {selected ? format(selected, "dd/MM/yyyy") : placeholder}
        </Button>
      </PopoverTrigger>
      <PopoverContent className="w-auto p-0" align="start">
        <Calendar
          mode="single"
          selected={selected}
          onSelect={handleSelect}
          locale={ptBR}
          captionLayout="dropdown"
          initialFocus
          formatters={{
            formatWeekdayName: (date) =>
              date.toLocaleDateString("pt-BR", { weekday: "narrow" }),
          }}
        />
      </PopoverContent>
    </Popover>
  )
}
