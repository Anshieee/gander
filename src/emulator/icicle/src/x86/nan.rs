//! A calculation without a result, such as 0/0, makes a negative NaN in x86. Some processors that run the emulator make a positive one.
//! A program shows the difference: `printf` writes `-nan`.
use pcode::{Block, Op, Value, VarNode};

pub fn make_negative(block: &mut Block) {
    let is_calculation = |op| matches!(op, Op::FloatAdd | Op::FloatSub | Op::FloatMul | Op::FloatDiv | Op::FloatSqrt);
    if cfg!(target_arch = "x86_64") || !block.instructions.iter().any(|step| is_calculation(step.op) && step.output.size <= 8) {
        return;
    }
    let mut next = block.next_tmp();
    let mut tmp = |size| {
        next -= 1;
        VarNode::new(next, size)
    };
    let mut new = Block::new();
    for step in std::mem::take(&mut block.instructions) {
        let (output, size) = (step.output, step.output.size);
        if !is_calculation(step.op) || size > 8 {
            new.push(step);
            continue;
        }
        // An input that is not a number goes to the result with its sign.
        let [a, b] = step.inputs.get();
        let inputs = if step.op == Op::FloatSqrt { vec![a] } else { vec![a, b] };
        let known = tmp(1);
        new.push((known, Op::Copy, Value::Const(0, 1)));
        for input in inputs {
            let is_nan = tmp(1);
            new.push((is_nan, Op::FloatIsNan, input));
            new.push((known, Op::BoolOr, (known, is_nan)));
        }
        new.push(step);
        let (is_nan, is_new, sign) = (tmp(1), tmp(1), tmp(size));
        new.push((is_nan, Op::FloatIsNan, output));
        new.push((is_new, Op::IntLess, (known, is_nan)));
        new.push((sign, Op::ZeroExtend, is_new));
        new.push((sign, Op::IntLeft, (sign, Value::Const(u64::from(size) * 8 - 1, size))));
        new.push((output, Op::IntOr, (output, sign)));
    }
    block.instructions = new.instructions;
}
